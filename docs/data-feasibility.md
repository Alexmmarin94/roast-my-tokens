# Viabilidad de fuentes

Verificación del 4 de diciembre de 2026. Se comprobó el checkout de `Alexmmarin94/roast-my-tokens` y el acceso de lectura a GitHub. El entorno de implementación es Linux con Node.js 24.22.3 y Codex CLI 0.172.0-alpha.2. Se generó el esquema JSON del App Server de esa versión y se contrastó con la documentación pública. La cuenta, los archivos y los workspaces del ordenador del usuario requieren comprobación local.

| Fuente | Datos disponibles o documentados | Integración y cobertura |
| --- | --- | --- |
| App Server de Codex, `account/read` y `account/rateLimits/read` | Identidad cuando el proveedor la devuelve, cubos con porcentaje, duración y siguiente fecha de reset. El mapa de cubos sustituye al campo antiguo de un solo cubo si está presente. | Implementado sobre stdio, verificado con contrato sintético. Se conserva un identificador local derivado de la identidad, el nombre de workspace y el plan disponibles. La semántica de la ventana y su inicio por defecto quedan como desconocidos. |
| App Server de Codex, `model/list` | Modelos visibles y niveles de esfuerzo del proveedor activo. | Implementado con paginación y caducidad de disponibilidad. El catálogo versionado conserva los nombres y criterios analíticos por separado. |
| Rollouts locales de Codex | Identificador de sesión, modelo y esfuerzo del contexto, velocidad en algunas versiones y contadores de tokens. Formatos nuevos incluyen registros de respuesta con propietario. | Implementado para JSONL y Zstandard. Los rollouts se contabilizan como actividad del dispositivo. Réplicas, eventos acumulados y prefijos heredados ambiguos se concilian de forma conservadora. Puede haber huecos por rotación, compactación, ausencia de datos en versiones antiguas o rollouts parciales. |
| ChatGPT, Work y Codex cloud | OpenAI documenta transición gradual a cuota compartida en planes elegibles y analíticas de Desktop en ciertos workspaces Enterprise/Edu. El App Server también documenta un resumen agregado de actividad de tokens con agrupación diaria opcional. | La cuota de App Server se muestra tal como llega. Atribuirla a un producto, hilo, agente o dispositivo requiere datos adicionales. El resumen agregado no se suma a sesiones locales porque podría cubrir la misma actividad. |
| Exportación de ChatGPT | Historial en cuentas elegibles. La exportación general no documenta cuota exacta por mensaje, ni modelos efectivos completos. | Fuera de la captura inicial. Para cuota personal se admite entrada manual. |
| OpenAI API de organización | Uso y costes por organización de API para credenciales y permisos aplicables. | Libro distinto del de suscripción y de los créditos. El panel no lo usa como fuente de cuota de ChatGPT. |

## Puntos de referencia

- [ccusage, fuente Codex y diferencias entre formatos](https://github.com/ccusage/ccusage/blob/b3a135bdd32461b2f18d51c84825776efeaf44c9/docs/guide/codex/index.md) documenta deltas de acumulados, rollouts activos y archivados, Zstandard y contexto de modelo por turno.
- [CodexBar, tratamiento de rollouts y reconciliación](https://github.com/steipete/CodexBar/blob/a26ca57b518667a659d69524c473af2735069612/docs/codex.md) explica prefijos heredados, respuestas de propiedad comprobable y duplicación entre registros modernos y antiguos. Aquí se prioriza evitar sobrecontabilización cuando falta evidencia.
- [App Server de OpenAI](https://learn.chatgpt.com/docs/app-server), [tipos de protocolo](https://github.com/openai/codex/blob/6cc7213bfe77e9f5082eb0293992b523285c6512/codex-rs/protocol/src/protocol.rs) y [fixture upstream de rollout](https://github.com/openai/codex/blob/6cc7213bfe77e9f5082eb0293992b523285c6512/codex-rs/rollout/src/tests.rs) sirvieron de contrato.
- [Límites de ChatGPT y Codex](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits), [analíticas en Desktop](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop), [exportación de historial](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) y [costes de organización](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs) delimitan la cobertura.

## Comprobar tu cuenta y sesiones

1. Ejecuta `codex --version` y abre el panel con los comandos del README.
2. En Ajustes activa **Leer sesiones de la carpeta de Codex configurada**. Compara los tokens de un periodo y una sesión que ya exista con los registros locales o con el informe de otra herramienta. Inspecciona la nota de cobertura en Ajustes.
3. Activa **Consultar cuota y modelos con la sesión de Codex**. Compara porcentaje, ventana y reset con **Uso** en Codex o ChatGPT para la misma cuenta. Una cuota de API-key, una cuenta no conectada o una versión incompatible pueden no devolver ventanas.
4. Si el reset disponible corresponde a un ciclo fijo de duración conocida, selecciónalo y confirma el ciclo en Ajustes. Las lecturas continuas se empiezan a guardar al activar el colector y la proyección necesita al menos dos horas de cobertura.
5. Contrasta los modelos devueltos con el selector de Codex. El roast local se abstiene si faltan observaciones comparables o disponibilidad verificada.

La comprobación usa sesiones existentes y consultas de metadatos. La prueba automatizada usa cuentas, rollouts y límites sintéticos.
