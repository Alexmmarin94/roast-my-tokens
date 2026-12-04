# Actualizar modelos, tarifas y reglas

El selector de modelos de Codex proporciona la disponibilidad de la cuenta al conectar el App Server. Sus resultados caducan por separado del catálogo. Los modelos nuevos que llegan en registros conservan su identificador y pueden aparecer en el ranking aunque todavía no tengan ficha.

## Editar y validar

1. Contrasta la [documentación de modelos](https://developers.openai.com/api/docs/models), [tarifas de créditos de Codex](https://learn.chatgpt.com/docs/pricing) y [precios de la API](https://developers.openai.com/api/docs/pricing). Registra fuente, alcance y fecha de verificación.
2. Edita `config/models.json`, `config/rate-cards.json`, `config/api-rate-cards.json`, `config/quota-policies.json` o `config/recommendation-rules.json` según lo que cambie. Reglas y plantillas tienen archivos distintos.
3. Actualiza el número del paquete en `config/manifest.json`. Conserva registros históricos y fechas reales de vigencia. Una tarifa con fecha de inicio desconocida guarda `effective_from: null` y permanece como referencia.
4. Ejecuta `npm run policies:check`, `npm test` y `npm run build`.

El esquema Zod valida referencias cruzadas entre fuentes, reglas, plantillas y modelos, además de condiciones y solapamientos de tarifas. Cada tarifa aplicable lleva vigencias, caducidad y unidad explícita. Los coeficientes de cuota de suscripción quedan desconocidos.

## Aplicar un catálogo sin reconstruir el panel

```sh
node packages/policies/export.ts > catalogo-roast.json
```

En Ajustes, selecciona **Cargar catálogo JSON**. La aplicación valida el paquete antes de aplicarlo y conserva la versión previa para poder volver a ella en el mismo navegador. **Restaurar incluido** recupera el catálogo de la compilación. El paquete se puede revisar con el diff de Git antes de distribuirlo.

Las referencias de créditos Astra y Sol se contrastaron con OpenAI el 4 de diciembre de 2026. Permanecen como referencia por falta de vigencias aplicables y evidencia de facturación por evento. El panel actual muestra comparaciones de configuración sin cifras de ahorro. Un cambio de umbral, esfuerzo admitido o plantilla se hace por datos. Un detector que requiera nueva evidencia necesita una implementación y pruebas.
