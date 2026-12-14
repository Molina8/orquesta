// Se carga antes que cualquier test (--import): los datos de Orquesta van a una carpeta temporal, nunca a ~/.orquesta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ORQ_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'orquesta-test-'));
process.env.ORQ_PORT = '0';
process.env.ORQ_PROYECTOS ??= path.join(process.env.ORQ_DATA, 'proyectos');
process.on('exit', () => fs.rmSync(process.env.ORQ_DATA!, { recursive: true, force: true }));
