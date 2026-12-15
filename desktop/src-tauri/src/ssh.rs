// SSH desde este ordenador, con el `ssh` del sistema y tus claves de siempre: ejecutar un guion en el servidor
// y mantener abierto el túnel hasta su Orquesta. No depende de Tauri, para poder probarlo suelto.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Debug, PartialEq)]
pub struct Host {
    pub destino: String,
    pub puerto: Option<u16>,
    pub clave: Option<String>,
}

impl Host {
    /// «usuario@host», «usuario@host:2222» o un alias de ~/.ssh/config. No deja colar opciones de ssh.
    pub fn leer(texto: &str, clave: Option<&str>) -> Result<Self, String> {
        let t = texto.trim();
        let t = t.strip_prefix("ssh ").unwrap_or(t).trim();
        let (destino, puerto) = match t.rsplit_once(':') {
            Some((d, p)) if !d.contains(':') => (d, Some(p.parse::<u16>().map_err(|_| "El puerto SSH no es válido".to_string())?)),
            _ => (t, None),
        };
        let vale = !destino.is_empty() && !destino.starts_with('-') && destino.chars().all(|c| c.is_ascii_alphanumeric() || "_.@:[]-".contains(c));
        if !vale { return Err("Escribe el servidor como usuario@direccion".into()); }
        let clave = clave.map(|c| c.trim().trim_matches('"').to_string()).filter(|c| !c.is_empty());
        Ok(Self { destino: destino.into(), puerto, clave })
    }

    fn args(&self) -> Vec<String> {
        let mut a: Vec<String> = ["BatchMode=yes", "StrictHostKeyChecking=accept-new", "ConnectTimeout=12", "ServerAliveInterval=15", "ServerAliveCountMax=3"]
            .iter().flat_map(|o| ["-o".to_string(), o.to_string()]).collect();
        if let Some(p) = self.puerto { a.extend(["-p".into(), p.to_string()]); }
        if let Some(c) = &self.clave { a.extend(["-i".into(), c.clone()]); }
        a
    }
}

fn ssh(args: &[String]) -> Command {
    let mut c = Command::new("ssh");
    c.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // sin ventana de consola
    }
    c
}

/// El error de `ssh`, en claro.
pub fn explica(err: &str) -> String {
    let t = err.trim();
    let tiene = |l: &[&str]| l.iter().any(|x| t.contains(x));
    if tiene(&["IDENTIFICATION HAS CHANGED", "Host key verification failed"]) {
        "La identidad de ese servidor ha cambiado desde la última vez. Si lo has reinstalado, borra su línea del archivo known_hosts de tu carpeta .ssh".into()
    } else if tiene(&["not accessible"]) && tiene(&["Permission denied"]) {
        "No se encuentra el archivo de esa clave SSH: revisa la ruta".into()
    } else if tiene(&["Permission denied", "Too many authentication failures"]) {
        "Este ordenador no entra en ese servidor con tu clave SSH. Si la clave tiene otro nombre, indica su archivo en «Clave»; si tiene frase, cárgala antes con ssh-add".into()
    } else if tiene(&["Connection refused"]) {
        "Ese servidor rechaza la conexión SSH. Si usa otro puerto, escríbelo al final: usuario@direccion:2222".into()
    } else if tiene(&["timed out", "No route to host", "unreachable"]) {
        "Ese servidor no responde. Comprueba que está encendido y que la dirección es esa".into()
    } else if tiene(&["Could not resolve"]) {
        "No se encuentra ese servidor: revisa la dirección".into()
    } else if t.is_empty() {
        "La conexión SSH se ha cerrado".into()
    } else {
        t.chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect()
    }
}

/// Lee todo lo que llega (para que ssh no se quede parado) y guarda el final.
fn recoger(mut r: impl Read + Send + 'static) -> (Arc<Mutex<String>>, thread::JoinHandle<()>) {
    let txt = Arc::new(Mutex::new(String::new()));
    let t = txt.clone();
    let h = thread::spawn(move || {
        let mut b = [0u8; 1024];
        while let Ok(n) = r.read(&mut b) {
            if n == 0 { break; }
            let mut s = t.lock().unwrap();
            s.push_str(&String::from_utf8_lossy(&b[..n]));
            if s.len() > 8000 { *s = s.chars().skip(4000).collect(); }
        }
    });
    (txt, h)
}

/// Ejecuta un guion de bash en el servidor y va entregando cada línea que escribe. Err: lo que ha fallado, en claro.
pub fn ejecutar(h: &Host, guion: &str, mut linea: impl FnMut(&str)) -> Result<(), String> {
    let mut a = h.args();
    a.extend(["-T", "--", &h.destino, "bash -s"].map(String::from));
    let mut p = ssh(&a).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
        .map_err(|e| format!("No se puede usar ssh en este ordenador: {e}"))?;
    let (err, lector) = recoger(p.stderr.take().unwrap());
    // En Windows git puede haber guardado el guion con \r\n, y bash no lo entiende. El envío va aparte: si ssh no
    // conecta, falla al escribir y lo que importa es su error.
    let texto = guion.replace("\r\n", "\n");
    let mut entrada = p.stdin.take().unwrap();
    let envio = thread::spawn(move || { let _ = entrada.write_all(texto.as_bytes()); });
    let mut fallo = None;
    for l in BufReader::new(p.stdout.take().unwrap()).split(b'\n').map_while(Result::ok) {
        let l = String::from_utf8_lossy(&l).trim_end().to_string();
        if let Some(f) = l.strip_prefix("FALLO ") { fallo = Some(f.to_string()); }
        linea(&l);
    }
    let fin = p.wait().map_err(|e| e.to_string())?;
    let _ = envio.join();
    let _ = lector.join();
    if let Some(f) = fallo { return Err(f); }
    if fin.success() { return Ok(()); }
    let e = err.lock().unwrap();
    Err(if fin.code() == Some(255) { explica(&e) } else { format!("Algo ha fallado en el servidor: {}", explica(&e)) })
}

/// Primer puerto local libre (con el siguiente, que es el de la vista previa) a partir de `desde`.
pub fn puerto_libre(desde: u16) -> Result<u16, String> {
    let libre = |p| TcpListener::bind(("127.0.0.1", p)).is_ok();
    (desde..desde.saturating_add(400)).step_by(2).find(|&p| libre(p) && libre(p + 1)).ok_or_else(|| "No hay puertos libres en este ordenador".into())
}

/// Túnel hasta la Orquesta del servidor. Si se corta (red, reposo del portátil), se vuelve a abrir solo en el mismo puerto.
pub struct Tunel {
    hijo: Arc<Mutex<Option<Child>>>, // None: cerrado a propósito
}

impl Tunel {
    pub fn abrir(h: &Host, local: u16, remoto: u16) -> Result<Self, String> {
        let mut a = h.args();
        a.extend(["-N", "-o", "ExitOnForwardFailure=yes"].map(String::from));
        for n in [0, 1] { a.extend(["-L".into(), format!("127.0.0.1:{}:127.0.0.1:{}", local + n, remoto + n)]); }
        a.extend(["--".into(), h.destino.clone()]);
        let (p, _) = Self::lanzar(&a, local)?;
        let hijo = Arc::new(Mutex::new(Some(p)));
        let vigila = hijo.clone();
        thread::spawn(move || {
            let mut espera = 1;
            loop {
                thread::sleep(Duration::from_secs(1));
                match vigila.lock().unwrap().as_mut() {
                    None => return,
                    Some(p) => if matches!(p.try_wait(), Ok(None)) { espera = 1; continue; },
                }
                thread::sleep(Duration::from_secs(espera));
                espera = (espera * 2).min(20);
                if vigila.lock().unwrap().is_none() { return; }
                if let Ok((mut nuevo, _)) = Self::lanzar(&a, local) {
                    match vigila.lock().unwrap().as_mut() {
                        Some(v) => *v = nuevo,
                        None => { let _ = nuevo.kill(); let _ = nuevo.wait(); return; } // lo han cerrado mientras tanto
                    }
                }
            }
        });
        Ok(Self { hijo })
    }

    /// Arranca ssh y espera a que el puerto local responda, o a que ssh se rinda.
    fn lanzar(a: &[String], local: u16) -> Result<(Child, Instant), String> {
        let mut p = ssh(a).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn()
            .map_err(|e| format!("No se puede usar ssh en este ordenador: {e}"))?;
        let (err, lector) = recoger(p.stderr.take().unwrap());
        let ini = Instant::now();
        while ini.elapsed() < Duration::from_secs(25) {
            if let Ok(Some(_)) = p.try_wait() {
                let _ = lector.join();
                let e = err.lock().unwrap();
                return Err(explica(&e));
            }
            if TcpStream::connect_timeout(&([127, 0, 0, 1], local).into(), Duration::from_millis(300)).is_ok() { return Ok((p, ini)); }
            thread::sleep(Duration::from_millis(120));
        }
        let _ = p.kill();
        let _ = p.wait();
        Err("Ese servidor tarda demasiado en responder".into())
    }

    pub fn cerrar(&self) {
        if let Some(mut p) = self.hijo.lock().unwrap().take() { let _ = p.kill(); let _ = p.wait(); }
    }
}

impl Drop for Tunel {
    fn drop(&mut self) { self.cerrar(); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_host_admite_puerto_y_no_cuela_opciones() {
        let h = Host::leer(" root@1.2.3.4:2222 ", Some("\"C:\\Users\\yo\\.ssh\\otra\"")).unwrap();
        assert_eq!((h.destino.as_str(), h.puerto, h.clave.as_deref()), ("root@1.2.3.4", Some(2222), Some("C:\\Users\\yo\\.ssh\\otra")));
        assert_eq!(Host::leer("ssh root@taren", Some(" ")).unwrap(), Host { destino: "root@taren".into(), puerto: None, clave: None });
        for malo in ["", "-oProxyCommand=x", "a b", "root@x;ls", "root@x:hola"] { assert!(Host::leer(malo, None).is_err(), "{malo}"); }
    }

    #[test]
    fn los_errores_se_explican() {
        assert!(explica("root@x: Permission denied (publickey).").contains("clave SSH"));
        assert!(explica("Warning: Identity file /x not accessible: No such file or directory.\nroot@x: Permission denied (publickey).").contains("revisa la ruta"));
        assert!(explica("ssh: connect to host x port 22: Connection refused").contains("rechaza"));
        assert!(explica("Host key verification failed.").contains("identidad"));
        assert_eq!(explica("algo raro"), "algo raro");
    }

    #[test]
    fn el_puerto_libre_se_salta_los_ocupados() {
        let a = puerto_libre(39100).unwrap();
        let _ocupado = TcpListener::bind(("127.0.0.1", a + 1)).unwrap();
        assert!(puerto_libre(a).unwrap() > a);
    }

    // Contra un servidor de verdad: ORQ_PRUEBA_SSH=usuario@host:puerto y ORQ_PRUEBA_CLAVE=ruta.
    #[test]
    #[ignore]
    fn servidor_real() {
        let h = Host::leer(&std::env::var("ORQ_PRUEBA_SSH").unwrap(), std::env::var("ORQ_PRUEBA_CLAVE").ok().as_deref()).unwrap();
        let mut sale = vec![];
        ejecutar(&h, "echo uno\r\necho dos\r\n", |l| sale.push(l.to_string())).unwrap();
        assert_eq!(sale, ["uno", "dos"]);
        assert_eq!(ejecutar(&h, "echo 'FALLO no hay sitio'; exit 1", |_| {}).unwrap_err(), "no hay sitio");
        let p = puerto_libre(39300).unwrap();
        let pide = || {
            let mut c = TcpStream::connect(("127.0.0.1", p)).ok()?;
            c.write_all(b"GET /manifest.webmanifest HTTP/1.0\r\n\r\n").ok()?;
            let mut s = String::new();
            c.read_to_string(&mut s).ok()?;
            Some(s.contains("Orquesta"))
        };
        let t = Tunel::abrir(&h, p, 18110).unwrap();
        assert_eq!(pide(), Some(true));
        t.hijo.lock().unwrap().as_mut().unwrap().kill().unwrap();
        thread::sleep(Duration::from_secs(5));
        assert_eq!(pide(), Some(true), "se vuelve a abrir solo");
        t.cerrar();
        assert!(TcpStream::connect(("127.0.0.1", p)).is_err(), "cerrado del todo");
    }
}
