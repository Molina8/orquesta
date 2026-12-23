// Límite de intentos: a partir del 5.º fallo en 15 minutos hay que esperar, cada vez más (30 s, 1 min… hasta 15 min).
const VENTANA = 15 * 60e3;

export class Intentos {
  private fallos: number[] = [];
  constructor(private ahora: () => number = Date.now) {}
  /** Milisegundos que hay que esperar antes de volver a probar (0: se puede ya). */
  espera() {
    const t = this.ahora();
    this.fallos = this.fallos.filter((x) => t - x < VENTANA);
    if (this.fallos.length < 5) return 0;
    const pausa = Math.min(VENTANA, 30e3 * 2 ** (this.fallos.length - 5));
    return Math.max(0, this.fallos[this.fallos.length - 1] + pausa - t);
  }
  /** Apunta un fallo y devuelve cuántos van. */
  fallo() { this.fallos.push(this.ahora()); return this.fallos.length; }
  bien() { this.fallos = []; }
}
