# RoastMyTokens

Panel local en español para consultar cuotas, explorar actividad de Codex y sacar consejos de uso con un roast opcional.

## Ejecutarlo en tu ordenador

Necesitas Node.js 24.12 o posterior. Para la cuota y la disponibilidad de modelos, ten instalada la CLI de Codex con tu sesión habitual de ChatGPT.

```sh
npm ci
npm run build
npm start
```

Abre [el panel local](http://127.0.0.1:4173) o [el modo compacto](http://127.0.0.1:4173/compact). Por defecto verás una demo identificada como simulada. En **Ajustes → Origen de datos** puedes activar independientemente estas dos fuentes.

- **Sesiones de la carpeta de Codex.** Lee los archivos de `sessions/` y `archived_sessions/` del directorio que Codex ya usa. Los rankings muestran actividad del dispositivo y el periodo seleccionado.
- **Cuota y modelos con la sesión de Codex.** Usa el App Server de la CLI para consultar las ventanas de la cuenta activa y las configuraciones del selector de modelos. Sigue funcionando con lecturas manuales si tu versión o cuenta no devuelve la cuota.

Para indicar otra carpeta de sesiones o usar otro puerto, ejecuta `npm start -- --sessions-home "/ruta/a/tu/directorio-de-codex" --port 4174`. Esta ruta solo cambia la carpeta de registros. El App Server usa la configuración y sesión que ya tiene la CLI invocada. Puedes elegir otro binario con `--codex-bin` y guardar SQLite en otra carpeta con `--data-dir`. El valor por defecto es `.local-data/`.

`npm run dev` abre el frontend en modo autónomo, sin colector. Puedes importar archivos `.jsonl` de Codex y copias `.json` de metadatos o guardar lecturas manuales. Usa el colector para archivos comprimidos `.jsonl.zst` y sesiones grandes. Los navegadores compatibles pueden instalar la aplicación desde el panel servido por `npm start`.

## Interpretar los datos

| Dato | Qué representa |
| --- | --- |
| Cuota | Lectura comunicada por Codex o introducida manualmente. Cada ventana tiene su propio porcentaje. |
| Tokens observados | Entrada más salida registrada en sesiones locales. Caché y razonamiento se conservan como subconjuntos cuando constan. |
| Ritmo | Proyección condicional tras varias lecturas continuas de un ciclo fijo. En una cuota de proveedor, confirma la semántica en Ajustes si conoces su política. |
| Roast | Consejo a partir de esfuerzo observado y un ajuste alternativo ofrecido por el selector de Codex. Estimar ahorro o afirmar calidad equivalente requiere evidencia adicional. |

En modo local, al coincidir registros importados y recogidos por el colector, el ranking prioriza el colector para evitar duplicados. Las ventanas de cuota de sesiones o cuentas distintas se consultan por separado. ChatGPT y Work tienen cobertura de cuota solo si tu proveedor la incluye en el límite reportado. El desglose absoluto por producto o conversación de esos servicios requiere otra fuente. [Viabilidad y comprobación local](docs/data-feasibility.md).

## Mantener el proyecto

- [Especificación de producto](docs/PRODUCT_SPEC.md)
- [Contrato de datos](docs/data-contract.md)
- [Actualizar tarifas, modelos y reglas](docs/UPDATING_POLICIES.md)
- [Privacidad y controles](docs/PRIVACY.md)

```sh
npm run policies:check
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

La prueba de navegador levanta su propio colector y simula Codex con un servicio de prueba. Puedes usar Chromium instalado con `ROAST_CHROMIUM=/ruta/a/chromium npm run test:browser`.
