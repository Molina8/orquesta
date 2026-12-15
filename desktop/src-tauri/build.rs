fn main() {
    // Declarar las órdenes hace que cada página necesite permiso para usarlas (ver capabilities/): las de un servidor
    // no pueden conectar, instalar ni cambiar la lista.
    let ordenes = &["mis_servidores", "ir_a_inicio", "lista", "anadir_url", "comprobar_ssh", "instalar_ssh", "anadir_ssh", "quitar", "conectar"];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(ordenes))).expect("tauri-build");
    println!("cargo:rerun-if-changed=../../scripts/instalar.sh");
}
