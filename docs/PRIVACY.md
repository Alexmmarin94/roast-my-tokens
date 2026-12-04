# Privacidad

La web abre en demo y activa cada fuente local desde Ajustes. El colector escucha en loopback y consulta únicamente los directorios de sesiones configurados. SQLite guarda datos normalizados y aplica una retención de 90 días a los datos del colector. IndexedDB guarda las importaciones, lecturas manuales y una copia de los últimos datos del colector para uso sin conexión. Esa copia queda marcada como anterior cuando no hay conexión.

El parser lee metadatos de sesión, actividad y configuración del modelo. Los prompts, texto de respuestas, resultados de herramientas y rutas de los registros no pasan al almacenamiento ni al panel. La integración usa el proceso de Codex y su autenticación existente. Los nombres de cuenta, credenciales y tokens de autenticación no se exportan.

Ocultar títulos y excluir conversaciones se puede hacer desde el panel. Ajustes permite pausar la captura, exportar metadatos o borrar el historial de la aplicación. Si el colector se encuentra desconectado, el borrado en el navegador alcanza su copia local. Para borrar el historial del colector, vuelve a conectarlo y usa el mismo control. Los archivos originales permanecen en la carpeta de Codex.

El servidor valida Host y Origin, protege las operaciones mediante una sesión local y evita caché HTTP para la API. El service worker almacena la interfaz y recursos estáticos. Las plantillas, el cálculo y la lectura de sesiones se ejecutan sin un proveedor de IA para el roast.
