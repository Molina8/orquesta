// Actualizaciones de la app de escritorio. Busca al arrancar y cada 6 horas; si hay versión nueva, la descarga
// en segundo plano (firmada: si la firma no cuadra con nuestra clave pública, no se usa), avisa con una notificación
// y deja «Instalar Orquesta X y reiniciar» en el menú de la app y en el de la bandeja. Nunca se instala sin que lo pulses.
// Todo ocurre aquí, en Rust: las páginas del servidor no pueden lanzar una instalación.
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::MenuItem;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::{Update, UpdaterExt};

pub const ID: &str = "actualizar";
const BUSCAR: &str = "Buscar actualizaciones";

pub struct Estado {
    items: Vec<MenuItem<Wry>>,
    lista: Mutex<Option<(Update, Vec<u8>)>>,
    buscando: Mutex<bool>,
}

impl Estado {
    pub fn new(items: Vec<MenuItem<Wry>>) -> Self {
        Self { items, lista: Mutex::new(None), buscando: Mutex::new(false) }
    }
    fn poner(&self, texto: &str, activo: bool) {
        for it in &self.items {
            let _ = it.set_text(texto);
            let _ = it.set_enabled(activo);
        }
    }
}

pub fn texto_inicial() -> &'static str { BUSCAR }

/// Primera búsqueda a los 20 s de arrancar y luego cada 6 horas.
pub fn arrancar(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            buscar(&app, false).await;
            tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
        }
    });
}

/// Clic en el menú: instala la descargada y reinicia; si no hay ninguna, busca ahora.
pub fn pulsar(app: &AppHandle) {
    let lista = app.state::<Estado>().lista.lock().unwrap().take();
    match lista {
        Some((u, bytes)) => {
            app.state::<crate::servidores::Estado>().cerrar(); // aquí la app puede cerrarse sin pasar por «salir»
            // En Windows, install() abre el instalador y cierra la app él solo; en macOS hay que reiniciar.
            if let Err(e) = u.install(&bytes) {
                avisar(app, "No se pudo instalar la actualización", &e.to_string());
                app.state::<Estado>().poner(BUSCAR, true);
                return;
            }
            app.restart();
        }
        None => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { buscar(&app, true).await });
        }
    }
}

async fn descargar(app: &AppHandle) -> tauri_plugin_updater::Result<Option<(Update, Vec<u8>)>> {
    let Some(u) = app.updater()?.check().await? else { return Ok(None) };
    let bytes = u.download(|_, _| {}, || {}).await?;
    Ok(Some((u, bytes)))
}

/// `a_mano`: la has pedido tú, así que también se avisa si no hay nada o si falla.
async fn buscar(app: &AppHandle, a_mano: bool) {
    let e = app.state::<Estado>();
    if let Some((u, _)) = e.lista.lock().unwrap().as_ref() {
        if a_mano { avisar(app, "Actualización lista", &format!("Orquesta {} ya está descargada: instálala desde el menú.", u.version)); }
        return;
    }
    {
        let mut b = e.buscando.lock().unwrap();
        if *b { return; }
        *b = true;
    }
    e.poner("Buscando actualizaciones…", false);
    let r = descargar(app).await;
    *e.buscando.lock().unwrap() = false;
    match r {
        Ok(Some((u, bytes))) => {
            let v = u.version.clone();
            *e.lista.lock().unwrap() = Some((u, bytes));
            e.poner(&format!("Instalar Orquesta {v} y reiniciar"), true);
            avisar(app, "Hay una versión nueva de la app", &format!("Orquesta {v} está descargada. Instálala desde el menú de Orquesta o desde el icono de la bandeja."));
        }
        Ok(None) => {
            e.poner(BUSCAR, true);
            if a_mano { avisar(app, "La app está al día", &format!("Tienes la última versión ({}).", app.package_info().version)); }
        }
        Err(err) => {
            e.poner(BUSCAR, true);
            if a_mano { avisar(app, "No se pudo buscar actualizaciones", &err.to_string()); }
        }
    }
}

fn avisar(app: &AppHandle, titulo: &str, texto: &str) {
    let _ = app.notification().builder().title(titulo).body(texto).show();
}
