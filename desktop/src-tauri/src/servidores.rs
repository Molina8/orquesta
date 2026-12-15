// Tus servidores: la lista vive en este ordenador y cada uno es independiente. Por SSH, la app abre el túnel con tu
// clave (e instala Orquesta si el servidor está vacío); por dirección, abre la que le digas (p. ej. la de Tailscale).
// Las páginas de un servidor solo pueden ver los nombres de la lista y pedir que se abra otro: conectar, instalar,
// añadir y quitar se hace desde la página local de inicio (ver capabilities/).
use crate::ssh::{self, Host, Tunel};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{ipc::Channel, AppHandle, Manager};

const INSTALAR: &str = include_str!("../../../scripts/instalar.sh");
/// ¿Hay Orquesta en marcha, en qué puerto y con qué contraseña? Quien entra por SSH ya es el dueño: no se la preguntamos.
const MIRAR: &str = r#"
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
p=$(systemctl --user show orquesta -p Environment 2>/dev/null | grep -o 'ORQ_PORT=[0-9]*' | head -1 | cut -d= -f2)
p=${p:-18110}
if command -v curl >/dev/null && curl -fsS --max-time 4 "http://127.0.0.1:$p/manifest.webmanifest" 2>/dev/null | grep -q Orquesta; then
  echo "PUERTO $p"
  grep -m1 '^  "password":' ~/.orquesta/config.json 2>/dev/null | sed 's/^/CLAVE /'
fi
exit 0
"#;

#[derive(Clone, Serialize, Deserialize)]
pub struct Servidor {
    id: String,
    nombre: String,
    /// Por dirección.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    /// Por SSH.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ssh: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    clave: Option<String>,
    /// Puerto de este ordenador. Siempre el mismo, para que la web conserve ahí sus ajustes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    local: Option<u16>,
}

#[derive(Default, Serialize, Deserialize)]
struct Lista {
    #[serde(default)]
    servidores: Vec<Servidor>,
    /// El último que abriste: es el que se abre al arrancar.
    #[serde(default)]
    ultimo: Option<String>,
}

#[derive(Default)]
pub struct Estado {
    tunel: Mutex<Option<(String, Tunel)>>,
}

impl Estado {
    /// Al salir o al actualizar: que no se quede ningún ssh suelto.
    pub fn cerrar(&self) { self.tunel.lock().unwrap().take(); }
}

#[derive(Serialize)]
pub struct Vista { id: String, nombre: String, actual: bool }
#[derive(Serialize)]
pub struct Entrada { url: String, password: Option<String> }

fn archivo(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let d = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join("servidores.json"))
}
fn leer(app: &AppHandle) -> Lista {
    archivo(app).ok().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn guardar(app: &AppHandle, l: &Lista) -> Result<(), String> {
    std::fs::write(archivo(app)?, serde_json::to_string_pretty(l).unwrap()).map_err(|e| format!("No se puede guardar la lista: {e}"))
}

fn nuevo_id(nombre: &str, l: &Lista) -> String {
    let base: String = nombre.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let base = base.trim_matches('-');
    let base = if base.is_empty() { "servidor" } else { base };
    (1..).map(|n| if n == 1 { base.to_string() } else { format!("{base}-{n}") }).find(|id| !l.servidores.iter().any(|s| &s.id == id)).unwrap()
}

/// Lo que cuenta el guion MIRAR: puerto y contraseña, o nada si ahí no hay Orquesta.
fn mirar(h: &Host) -> Result<Option<(u16, Option<String>)>, String> {
    let (mut puerto, mut clave) = (None, None);
    ssh::ejecutar(h, MIRAR, |l| {
        if let Some(p) = l.strip_prefix("PUERTO ") { puerto = p.trim().parse().ok(); }
        if let Some(c) = l.strip_prefix("CLAVE ") { clave = leer_clave(c); }
    })?;
    Ok(puerto.map(|p| (p, clave)))
}
/// De la línea `"password": "…",` del config.json, la contraseña.
fn leer_clave(linea: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(&format!("{{{}}}", linea.trim().trim_end_matches(','))).ok()?;
    v.get("password")?.as_str().map(String::from)
}

async fn aparte<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

// ---------- desde la página de un servidor ----------
#[tauri::command]
pub fn mis_servidores(app: AppHandle) -> Vec<Vista> {
    let l = leer(&app);
    l.servidores.into_iter().map(|s| Vista { actual: l.ultimo.as_ref() == Some(&s.id), id: s.id, nombre: s.nombre }).collect()
}
/// Abre otro servidor (`entrar`), la lista o, con `nuevo`, el formulario. Todo pasa por la página local de inicio.
#[tauri::command]
pub fn ir_a_inicio(app: AppHandle, entrar: Option<String>, nuevo: Option<bool>) {
    let q = match entrar {
        Some(id) if id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => format!("entrar={id}"),
        _ if nuevo == Some(true) => "nuevo=1".into(),
        _ => "cambiar=1".into(),
    };
    if let Some(w) = app.get_webview_window("main") { let _ = w.navigate(crate::inicio(&q)); }
}

// ---------- solo desde la página local de inicio ----------
#[tauri::command]
pub fn lista(app: AppHandle) -> serde_json::Value {
    let l = leer(&app);
    serde_json::json!({ "servidores": l.servidores, "ultimo": l.ultimo })
}

#[tauri::command]
pub fn anadir_url(app: AppHandle, nombre: String, url: String) -> Result<String, String> {
    let u: tauri::Url = url.trim().parse().map_err(|_| "Esa dirección no es válida".to_string())?;
    if !matches!(u.scheme(), "http" | "https") || u.host_str().is_none() { return Err("La dirección tiene que empezar por https://".into()); }
    let mut l = leer(&app);
    let nombre = if nombre.trim().is_empty() { u.host_str().unwrap().split('.').next().unwrap().to_string() } else { nombre.trim().to_string() };
    let id = nuevo_id(&nombre, &l);
    l.servidores.push(Servidor { id: id.clone(), nombre, url: Some(u.origin().ascii_serialization()), ssh: None, clave: None, local: None });
    guardar(&app, &l)?;
    Ok(id)
}

/// ¿Entra este ordenador en ese servidor? Devuelve si ya hay una Orquesta en marcha (si no, toca instalar).
#[tauri::command]
pub async fn comprobar_ssh(host: String, clave: Option<String>) -> Result<bool, String> {
    let h = Host::leer(&host, clave.as_deref())?;
    aparte(move || Ok(mirar(&h)?.is_some())).await
}

#[tauri::command]
pub async fn instalar_ssh(host: String, clave: Option<String>, progreso: Channel<String>) -> Result<(), String> {
    let h = Host::leer(&host, clave.as_deref())?;
    aparte(move || ssh::ejecutar(&h, INSTALAR, |l| { let _ = progreso.send(l.to_string()); })).await
}

#[tauri::command]
pub fn anadir_ssh(app: AppHandle, nombre: String, host: String, clave: Option<String>) -> Result<String, String> {
    let h = Host::leer(&host, clave.as_deref())?;
    let mut l = leer(&app);
    let nombre = if nombre.trim().is_empty() { h.destino.rsplit('@').next().unwrap().to_string() } else { nombre.trim().to_string() };
    let id = nuevo_id(&nombre, &l);
    let puerto = h.puerto.map(|p| format!(":{p}")).unwrap_or_default();
    l.servidores.push(Servidor { id: id.clone(), nombre, url: None, ssh: Some(format!("{}{puerto}", h.destino)), clave: h.clave, local: None });
    guardar(&app, &l)?;
    Ok(id)
}

#[tauri::command]
pub fn quitar(app: AppHandle, id: String) -> Result<(), String> {
    let mut l = leer(&app);
    l.servidores.retain(|s| s.id != id);
    if l.ultimo.as_ref() == Some(&id) { l.ultimo = None; }
    let e = app.state::<Estado>();
    let mut t = e.tunel.lock().unwrap();
    if t.as_ref().is_some_and(|(x, _)| *x == id) { t.take(); }
    guardar(&app, &l)
}

/// Deja el servidor listo para entrar y dice a qué dirección ir (y con qué contraseña, si se ha podido leer por SSH).
#[tauri::command]
pub async fn conectar(app: AppHandle, id: String) -> Result<Entrada, String> {
    aparte(move || {
        let mut l = leer(&app);
        let i = l.servidores.iter().position(|s| s.id == id).ok_or("Ese servidor ya no está en la lista")?;
        let s = l.servidores[i].clone();
        let estado = app.state::<Estado>();
        let entrada = if let Some(url) = s.url {
            estado.cerrar();
            Entrada { url, password: None }
        } else {
            let h = Host::leer(s.ssh.as_deref().unwrap_or(""), s.clave.as_deref())?;
            let (remoto, password) = mirar(&h)?.ok_or("Se entra por SSH, pero Orquesta no está en marcha en ese servidor")?;
            let mut t = estado.tunel.lock().unwrap();
            t.take(); // el anterior se cierra antes: así su puerto vuelve a estar libre
            let local = match s.local { Some(p) if ssh::puerto_libre(p) == Ok(p) => p, _ => {
                let usados = l.servidores.iter().filter_map(|x| x.local).max().map_or(28110, |p| p + 2);
                ssh::puerto_libre(usados)?
            } };
            *t = Some((id.clone(), Tunel::abrir(&h, local, remoto)?));
            l.servidores[i].local = Some(local);
            Entrada { url: format!("http://127.0.0.1:{local}"), password }
        };
        l.ultimo = Some(id);
        guardar(&app, &l)?;
        Ok(entrada)
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_clave_sale_de_su_linea() {
        assert_eq!(leer_clave(r#"  "password": "sol-mar-\"pino\"-123","#).as_deref(), Some("sol-mar-\"pino\"-123"));
        assert_eq!(leer_clave("basura"), None);
    }

    #[test]
    fn los_ids_no_se_repiten() {
        let mut l = Lista::default();
        for esperado in ["mi-servidor", "mi-servidor-2"] {
            let id = nuevo_id("Mi servidor", &l);
            assert_eq!(id, esperado);
            l.servidores.push(Servidor { id, nombre: "x".into(), url: None, ssh: None, clave: None, local: None });
        }
        assert_eq!(nuevo_id("¡!", &l), "servidor");
    }
}
