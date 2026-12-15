// Orquesta de escritorio: una ventana que abre tus servidores (ver servidores.rs), con menú propio,
// notificaciones del sistema, icono en la bandeja, atajo global (Ctrl+Alt+O) y recuerdo del tamaño de la ventana.
// Cerrar la ventana la esconde en la bandeja para que los avisos sigan llegando; «Salir» la cierra de verdad.
// La app se actualiza sola (ver actualizador.rs): descarga en segundo plano y tú eliges cuándo instalar.
mod actualizador;
mod servidores;
mod ssh;

use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};

/// Página local de inicio (tus servidores). En Windows el origen local es http://tauri.localhost.
fn inicio(consulta: &str) -> tauri::Url {
    let base = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
    format!("{base}/index.html?{consulta}").parse().expect("url local")
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(servidores::Estado::default())
        .invoke_handler(tauri::generate_handler![
            servidores::mis_servidores, servidores::ir_a_inicio, servidores::lista, servidores::anadir_url, servidores::comprobar_ssh,
            servidores::instalar_ssh, servidores::anadir_ssh, servidores::quitar, servidores::conectar
        ])
        .setup(|app| {
            // El mismo aviso de actualización en el menú de la app y en el de la bandeja.
            let act_menu = MenuItemBuilder::with_id(actualizador::ID, actualizador::texto_inicial()).build(app)?;
            let act_bandeja = MenuItemBuilder::with_id(actualizador::ID, actualizador::texto_inicial()).build(app)?;
            app.manage(actualizador::Estado::new(vec![act_menu.clone(), act_bandeja.clone()]));
            let app_menu = SubmenuBuilder::new(app, "Orquesta")
                .text("servidor", "Servidores…")
                .text("recargar", "Recargar")
                .item(&act_menu)
                .separator()
                .quit()
                .build()?;
            let edit_menu = SubmenuBuilder::new(app, "Edición")
                .undo()
                .redo()
                .separator()
                .cut()
                .copy()
                .paste()
                .select_all()
                .build()?;
            let menu = MenuBuilder::new(app).items(&[&app_menu, &edit_menu]).build()?;
            app.set_menu(menu)?;
            app.on_menu_event(|app, event| {
                if event.id().as_ref() == actualizador::ID { return actualizador::pulsar(app); }
                let Some(win) = app.get_webview_window("main") else { return };
                match event.id().as_ref() {
                    "servidor" => { let _ = win.navigate(inicio("cambiar=1")); }
                    "recargar" => { let _ = win.eval("location.reload()"); }
                    _ => {}
                }
            });

            // Bandeja: clic para abrir; menú con Abrir y Salir.
            let abrir = MenuItemBuilder::with_id("abrir", "Abrir Orquesta").build(app)?;
            let salir = MenuItemBuilder::with_id("salir", "Salir").build(app)?;
            let tray_menu = MenuBuilder::new(app).items(&[&abrir, &act_bandeja, &salir]).build()?;
            let mut tray = TrayIconBuilder::with_id("orquesta")
                .tooltip("Orquesta")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "abrir" => show_main(app),
                    "salir" => app.exit(0),
                    actualizador::ID => actualizador::pulsar(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Atajo global: Ctrl+Alt+O trae Orquesta al frente desde cualquier sitio.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Code, Modifiers, ShortcutState};
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_shortcuts(["ctrl+alt+o"])?
                        .with_handler(|app, shortcut, event| {
                            if event.state == ShortcutState::Pressed && shortcut.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyO) {
                                show_main(app);
                            }
                        })
                        .build(),
                )?;
            }
            actualizador::arrancar(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("no se pudo arrancar Orquesta");

    app.run(|app, event| {
        // macOS: clic en el icono del Dock con la ventana escondida → volver a mostrarla.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show_main(app);
        }
        if let tauri::RunEvent::Exit = event { app.state::<servidores::Estado>().cerrar(); }
        let _ = (app, event);
    });
}
