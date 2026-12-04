# RoastMyTokens — Especificación de producto y guía de implementación para Codex

Versión: 1.0 · Fecha de investigación: 4 de diciembre de 2026 · Estado: especificación para iniciar un repositorio nuevo.

## 1. Encargo y resultado esperado

Construir una aplicación web que permita entender el consumo de ChatGPT, Work y Codex, planificarlo hasta el siguiente restablecimiento y aprender a utilizar modelos y herramientas con más eficiencia. Una función opcional, **Roast me**, transforma oportunidades de mejora documentadas en bromas breves acompañadas de una explicación útil y una comparación visual.

La primera pantalla es una herramienta pragmática de consumo. El humor aparece cuando el usuario lo pide. El objetivo es que pueda dejarse abierta en un monitor auxiliar y consultarse de un vistazo, además de utilizarse en un navegador de escritorio o móvil.

**Nombre propuesto:** RoastMyTokens. **Repositorio:** `roast-my-tokens`.

**Descripción de GitHub, inferior a 350 caracteres:**

> A compact, local-first dashboard for ChatGPT, Work and Codex usage. Track quotas, forecast your pace to the next reset, and get evidence-based roasts with practical tips to use AI more efficiently.

El nombre es una propuesta de producto, sin garantía de disponibilidad de dominio o marca. No se debe incorporar branding que sugiera afiliación con OpenAI.

Este documento define el producto completo y una secuencia de entregas. Codex debe implementar, probar y documentar avances utilizables; no limitarse a otra propuesta. La disponibilidad real de datos determina qué métricas pueden habilitarse, sin eliminar del diseño las funciones solicitadas.

## 2. Decisiones de producto

| Área | Decisión |
| --- | --- |
| Plataforma | Web responsive e instalable como PWA; funcionamiento local como primera opción. |
| Pantallas | Modo compacto, modo ampliado y vista de roast. |
| Lectura principal | Porcentaje consumido del límite seleccionado, restante, fecha de reset y consejo de ritmo. |
| Histórico | Hoy, últimos 7 días, últimos 30 días y ciclo de restablecimiento activo. |
| Desglose | Chat, Work, Codex y Agentes, con categorías excluyentes y una categoría Sin atribuir cuando proceda. |
| Ranking | Pestañas Por modelo y Por conversación; agentes y tareas accesibles dentro de la segunda. |
| Roast | Ciclo, mes, semana o día; punchline, evidencia, consejo y comparación en ese orden. |
| Recomendaciones | Reglas explícitas apoyadas por documentación oficial; separar inferencia de hecho observado. |
| Actualizaciones | Catálogos de modelos, tarifas y reglas fuera de componentes y fuera del prompt de humor. |
| Privacidad | Metadatos primero; análisis de contenido opcional, con selección de conversaciones. |
| Idioma | Interfaz inicial en español, preparada para inglés. Código, comentarios, logs, tests y títulos de gráficos en inglés. |

La aplicación debe aportar valor aunque el usuario no active nunca el roast. No añadir funciones sociales, rachas que incentiven gastar, clasificaciones públicas, suscripciones o un backend comercial al primer alcance.

## 3. Qué respalda la documentación y qué debe verificarse

Las referencias completas están en la sección 20. Son una fotografía de la fecha de investigación: deben releerse al implementar cada integración o política.

| Hallazgo documentado | Consecuencia para el producto | Fuente |
| --- | --- | --- |
| OpenAI anuncia una transición a una cuota compartida entre ChatGPT y Codex desde diciembre; modelo y tarea influyen en el consumo. Instant no descuenta de esa cuota según esa página. | Detectar políticas aplicables a la cuenta. No asumir que todas las cuentas migraron ni que todos los chats son gratuitos. | S1 |
| Puede haber ventanas de cinco horas y semanales; no existe un número fijo de mensajes por cuota. | Modelar cada ventana por separado y mostrar cuál limita el uso. | S2 |
| La documentación distingue Chat, Work y Codex, y contempla niveles de razonamiento y velocidad. | Registrar experiencia, modelo, esfuerzo y velocidad por separado. | S3 |
| Los resets adquiridos pueden adelantar el ciclo, cuyo inicio depende de la siguiente solicitud. | No fijar el reset al lunes ni asumir una semana natural. Registrar cambios reales. | S4 |
| Existen analíticas oficiales por modelo y conversación para determinados planes y workspaces; sus totales pueden omitir actividad. | No prometer esas analíticas a cualquier cuenta personal. Admitir datos parciales. | S5 |
| La exportación permite obtener conversaciones en cuentas elegibles; no documenta una contabilidad completa de cuota por mensaje. | Utilizar exportaciones para contenido e historial, sin convertirlas en facturas ni reconstrucciones exactas de cuota. | S6 |
| El servidor local de Codex documenta `account/rateLimits/read`; el contexto del proveedor determina la cuenta consultada. | Investigar ese mecanismo con la versión instalada, validando identidad y capacidades. | S7 |
| El repositorio de Codex contiene eventos con tokens y datos de límites; hay incidencias sobre repetición de eventos de tokens. | Versionar parsers y deduplicar antes de agregar. | S8, S9 |
| OpenAI publica tarifas de créditos y API, con diferencias por modalidad y velocidad. | Mantener libros de tarifas distintos; no inferir ponderaciones de cuota desde dólares API. | S10, S11 |
| La selección de modelo depende de complejidad, precisión y coste; la guía histórica usa familias de modelos anteriores. | Usar los principios como orientación, sin trasladar automáticamente equivalencias a modelos nuevos. | S12 |
| El contexto reutilizado puede beneficiarse de caché; el comportamiento depende de modelo y modalidad. | Un chat largo por sí solo no demuestra desperdicio. | S13 |

**Límite de esta investigación:** se han consultado documentación y código públicos. No se ha verificado en una cuenta del usuario la captura de datos, la cobertura de Work desktop o un protocolo común para todos los productos. La fase inicial debe resolver esos puntos con datos reales autorizados y registrar los resultados.

## 4. Interfaz: vista principal

### 4.1 Orden visual

1. Cabecera pequeña: nombre, cuenta/workspace, estado de conexión y ajustes.
2. Indicador circular con porcentaje consumido; debajo, porcentaje restante y cuenta atrás hasta el reset.
3. Consejo de ritmo: mantener, reducir o margen para acelerar, con una frase corta.
4. Evolución desplegable: Hoy / 7 días / 30 días / Ciclo.
5. Principales consumos: Por modelo / Por conversación.
6. Botón **Roast me**.

En modo compacto, el gráfico comienza plegado y se muestran tres entradas de ranking. Todo el contenido ampliado sigue accesible. Evitar navegación compleja o una barra lateral permanente.

### 4.2 Indicador circular y cuota

- El centro muestra `64 % consumido`, nunca un porcentaje sin significado.
- Junto al círculo: `36 % restante` y `Se restablece el jueves a las 18:42` usando la zona del usuario.
- La cuota principal por defecto es semanal cuando exista. Si la de cinco horas se agota antes, mostrar una advertencia secundaria y permitir seleccionarla.
- Nunca sumar porcentajes de ventanas diferentes ni promediarlos en un indicador.
- Una cuenta con cuota mensual debe poder representarse sin cambiar el componente.
- Sin cuota verificable: `Cuota no disponible`, con acceso a importar o introducir una lectura manual. No mostrar 0 %.
- Mostrar última actualización; si la lectura tiene más de cinco minutos estando activo el colector, marcarla como desactualizada. El umbral es configurable.
- Una lectura manual es válida, pero debe identificarse como tal, sin sugerir conexión automática.

### 4.3 Desglose del círculo

El arco consumido puede dividirse en Chat, Work, Codex, Agentes y Sin atribuir. El arco libre representa lo restante. La leyenda explica los segmentos sin abrumar.

**Regla de atribución:** los agentes son un subconjunto del trabajo de Work/Codex. Para ofrecer cuatro categorías excluyentes, el segmento Agentes contiene únicamente eventos de agentes cuyo consumo esté separado de sus padres. Work y Codex excluyen esos mismos eventos. Guardar también la experiencia de origen para los detalles.

Si un total de padre ya incluye agentes y no puede separarse, conservarlo en Work/Codex y mostrar el indicador `Incluye agentes` en detalle. No crear un segmento de agentes inventado.

La segmentación debe utilizar la misma unidad que el arco: puntos porcentuales atribuibles a esa ventana. Si solo conocemos tokens por conversación y porcentaje global, mantener el círculo de cuota sin segmentos y mostrar debajo una barra `Actividad observada por tokens`. Nunca hacer que una proporción de tokens parezca cuota real.

Cuando solo parte del consumo sea atribuible, mostrar Sin atribuir. El desglose de lo observado puede superar la cobertura disponible de contenido; son problemas distintos.

### 4.4 Diseño y dimensiones

| Dimensión de validación | Comportamiento |
| --- | --- |
| 1024 × 600 | Pantalla auxiliar de referencia; resumen, ranking corto y botón de roast visibles con el gráfico plegado. |
| 600 × 1024 | Variante vertical; una columna y paneles expandibles. |
| 480 × 600 | Ventana pequeña; tipografía legible y detalles con desplazamiento vertical. |
| 390 × 844 | Móvil; botones accesibles y gráficas sin desbordamiento horizontal. |
| 1440 × 900 | Vista ampliada; resumen y evolución a la izquierda, ranking y oportunidades a la derecha. |

Estética utilitaria, sobria y con personalidad: fondo oscuro por defecto, modo claro opcional, cifras claras y un solo color de acento. Humor en las tarjetas de roast, sin mascota obligatoria ni animaciones constantes. Respetar reducción de movimiento, teclado y contraste. El estado no debe depender únicamente del color.

El modo compacto debe persistir y poder abrirse directamente mediante una ruta como `/compact`. Incluir pantalla completa mediante una acción del usuario. La compatibilidad con Plash es un objetivo de visualización que deberá probarse; no asumir que las API de PWA, conexiones locales o pantalla completa funcionan allí igual.

## 5. Evolución y periodos

| Selector | Intervalo y agrupación |
| --- | --- |
| Hoy | Desde las 00:00 de la zona local hasta ahora; agrupación horaria. |
| 7 días | Hoy y seis días naturales anteriores; agrupación diaria. |
| 30 días | Hoy y 29 días naturales anteriores; agrupación diaria. |
| Ciclo | Desde el inicio conocido del ciclo de cuota seleccionado hasta ahora; agrupación adaptativa. |

La última barra puede ser un periodo parcial. Usar UTC al almacenar e intervalos `[start, end)` al consultar; calcular límites locales teniendo en cuenta horario de verano. La zona inicial es Europe/Madrid, editable.

En el roast, `Día`, `Semana`, `Mes` y `Ciclo` corresponden respectivamente a estos mismos cuatro intervalos. `Mes` debe llevar el subtítulo `Últimos 30 días`, sin implicar mes natural.

**Gráficos:**

- Ciclo: línea de porcentaje consumido, marcadores de lectura y proyección discontinua hasta el reset. Añadir una trayectoria de referencia compatible con el presupuesto restante.
- Hoy: incrementos por hora si son medibles; si solo hay snapshots distantes, representar el intervalo conocido, sin repartirlo uniformemente como hecho.
- 7/30 días: consumo diario en la unidad disponible y comparable. Los puntos porcentuales consumidos pueden acumularse entre ciclos solo como `puntos de cuota consumidos`, si capacidad y política son comparables. No rotularlos `% de tu límite semanal`.
- Cuando cambie cuota, plan o política, separar series o cambiar explícitamente de unidad. Preferir tokens o créditos compatibles si el porcentaje deja de ser comparable.
- La evolución histórica comienza cuando existen registros. No fabricar 30 días a partir de la lectura actual.
- Los huecos aparecen como huecos, nunca como barras de consumo cero.
- Separar valores medidos, aproximados y proyectados visualmente; incluir tabla accesible alternativa.

## 6. Consejo de ritmo hasta el reset

Debe responder: `¿Puedo mantener este ritmo hasta el restablecimiento?` y `¿Cuánto debería cambiarlo?`. Es una proyección condicional, no una garantía.

### 6.1 Cálculo inicial

Para cada ventana de cuota de capacidad estable, definir:

- `u`: porcentaje consumido más reciente, de 0 a 100.
- `r`: puntos porcentuales por hora, estimados a partir de incrementos válidos dentro del mismo ciclo.
- `h`: horas hasta el reset comunicado por el proveedor.
- `b`: reserva configurable en puntos porcentuales, 5 por defecto; no equivale al 5 % de lo restante.
- `available = max(0, 100 - u - b)`.
- `safeRate = available / h` para `h > 0`.
- `projectedAtReset = u + r * h`; conservar valores superiores a 100 para explicar el agotamiento anticipado.
- `adjustment = safeRate / r - 1` para `r > 0`.
- `exhaustionHours = (100 - u) / r` si `r > 0`.

Si `adjustment` es negativo, recomendar reducir `100 * abs(adjustment)` por ciento respecto al ritmo observado. Si es positivo, expresar el margen potencial para acelerar. Esa variación es sobre el ritmo, no una cantidad de puntos de cuota.

Ejemplos sintéticos para tests:

| Estado | Resultado |
| --- | --- |
| `u=60`, `h=48`, `r=1`, `b=5` | `safeRate≈0.729`; reducir aproximadamente un 27 %. |
| `u=20`, `h=48`, `r=0.5`, `b=5` | `safeRate≈1.5625`; margen teórico del 212.5 % sobre el ritmo actual. La UI prioriza `Vas con margen` y deja la cifra extrema en detalle. |
| `u=64`, `h=48`, `r=0`, `b=5` | No dividir entre cero ni decir `acelera infinito`; mostrar margen restante sin porcentaje de aceleración. |
| Reset desconocido o lecturas insuficientes | `Necesitamos más datos para estimar tu ritmo`. |

### 6.2 Estimación del ritmo y límites

Primera versión: media de incrementos válidos durante las últimas 24 horas, dentro del mismo ciclo, dividida por el tiempo de cobertura continua observado. El tiempo sin actividad cuenta si el colector tiene cobertura; una desconexión prolongada es un hueco. Requerir al menos tres lecturas válidas que cubran dos horas y mostrar confianza baja antes de 12 horas. Son parámetros de producto configurables.

Usar lecturas brutas en el cálculo; redondear únicamente al presentar. No estimar consumo por turno mediante diferencias de porcentajes enteros.

La UI debe decir: `Con el ritmo observado en las últimas 24 h, reduce aproximadamente un 27 % para llegar con un 5 % de reserva`. Ajustar la frase al intervalo realmente observado.

Si el usuario concentra trabajo entre semana, ofrecer más adelante un calendario de actividad o escenarios. La primera proyección usa tiempo transcurrido continuo y lo explica en detalle; no implica que trabaje 24 horas al día.

Evaluar todas las ventanas activas. La recomendación global debe respetar la más restrictiva e indicar cuál es. Si ambas miden el mismo uso, puede compararse el factor de ritmo admisible de cada una. Si miden conceptos distintos, dar consejos separados.

Ante cambios inesperados de reset, capacidad o porcentaje decreciente, iniciar un segmento nuevo o marcar corrección pendiente. No producir consumo negativo ni asumir que toda caída es un reset. Distinguir ventanas activadas por la primera solicitud de ventanas deslizantes: no utilizar un único reset futuro para pronosticar una ventana móvil sin el historial que exige su política.

## 7. Principales consumos

Un mismo selector temporal controla evolución y ranking; el roast hereda el periodo al abrirse y permite cambiarlo de forma independiente, con etiqueta visible.

### Por modelo

Mostrar nombre, experiencia cuando sea relevante, consumo, participación sobre el total comparable observado y una barra horizontal. Agrupar inicialmente por modelo y permitir desplegar razonamiento y velocidad. No mezclar alias de Chat con un modelo técnico sin un mapeo verificado y fechado.

### Por conversación

Mostrar título abreviado o alias privado, experiencia, consumo del periodo y participación. Al abrir:

- Modelo o combinación de modelos utilizados.
- Esfuerzo y velocidad si se conocen.
- Desglose de consumo del periodo; el consumo de toda la vida es secundario y se etiqueta expresamente.
- Agentes hijos y tareas vinculadas cuando existan datos.
- Oportunidades de mejora y sus evidencias.
- Enlace a la conversación original solo cuando exista un identificador y formato de URL verificados.

Selector de unidad: cuota atribuida / créditos / tokens / equivalente API, habilitando solo lo disponible. Cada ranking debe mostrar su unidad y cobertura. Nunca ordenar juntos euros, créditos, mensajes y tokens. `18 % de los tokens observados` no significa `18 % de la cuota semanal`.

## 8. Roast me: experiencia y contenido

Botón principal `Roast me`. Al pulsarlo, elegir Día / Semana / Mes / Ciclo y nivel Suave / Picante; Suave es el valor inicial. Mostrar hasta tres hallazgos de calidad, con posibilidad de ver más. No es obligatorio encontrar algo criticable.

Cada tarjeta contiene:

1. **Punchline:** una frase memorable sobre el patrón observado.
2. **Dónde ocurrió:** conversación o tarea y periodo; usar alias cuando se active privacidad de pantalla.
3. **Qué pasó:** una o dos frases con hechos concretos.
4. **Prueba esto:** alternativa específica disponible para esa cuenta y tarea.
5. **Comparación:** gráfico pequeño de uso registrado frente a escenario alternativo, si es calculable.
6. **Confianza y fuente:** etiqueta breve y enlace desplegable a documentación y método.

La explicación visible debe ocupar aproximadamente 40–90 palabras, además de etiquetas. Mantener el razonamiento técnico en un desplegable `Cómo lo calculamos`.

Ejemplo inventado, utilizable únicamente en la demo:

> **Has convocado al comité científico para traducir «nos vemos mañana».**
>
> En «Traducción breve» usaste un ajuste de razonamiento alto para una traducción de una frase sin requisitos especiales. Prueba primero Instant, si está disponible en tu cuenta. Es una recomendación por tipo de tarea; todavía no hemos comparado la calidad de ambas respuestas.

Segundo ejemplo inventado:

> **El ascensor llevaba modo cohete para subir un piso.**
>
> En «Cambio de título» utilizaste velocidad premium. Si no tenías prisa, Standard era una alternativa disponible. La diferencia de tarifa puede estimarse si conocemos tu plan, modalidad y condiciones vigentes; no demuestra que la respuesta hubiera sido igual.

El sistema debe reconocer un uso exigente justificado: `En este periodo no encontramos sobreuso claro. Tus tareas complejas explican buena parte del consumo`. La falta de sobreuso no es un fallo del producto.

## 9. Motor de recomendaciones y calidad de evidencia

Separar cuatro capas: hechos de uso → detección de candidatos → cálculo de escenarios → redacción del roast. Un LLM puede redactar o ayudar a clasificar; no debe inventar cantidades ni decidir tarifas.

### 9.1 Tipos de afirmación

| Tipo | Qué puede afirmar |
| --- | --- |
| Observación | `Usaste este modelo con este ajuste`; requiere metadatos verificables. |
| Orientación documentada | `OpenAI describe esta opción para tareas cotidianas`; requiere fuente aplicable. |
| Inferencia de la aplicación | `Esta tarea parece candidata a un modelo más ligero`; indicar incertidumbre. |
| Escenario de tarifa | `Con el mismo volumen de tokens, la tarifa alternativa sería X`; no afirma igualdad de calidad ni de tokens reales. |
| Comparación ejecutada | `En esta muestra, ambas alternativas cumplieron esta rúbrica`; limitar la conclusión a la prueba. |

La documentación de OpenAI orienta sobre capacidades, precios y controles. No demuestra el contrafactual de una conversación concreta. Sin una evaluación adecuada queda prohibido afirmar `gastaste X de más sin mejorar el resultado`.

### 9.2 Reglas iniciales

| ID | Señal | Consejo | Cuándo abstenerse |
| --- | --- | --- | --- |
| R01 | Transformación breve y cerrada con modelo/esfuerzo exigente. | Probar una opción más ligera disponible o menor razonamiento. | Tarea ambigua, sensibilidad alta, contexto omitido o necesidad explícita de precisión. |
| R02 | Fast/Ultrafast con tarifa superior aplicable y sin requisito de latencia conocido. | Considerar Standard; mostrar compensación entre velocidad y consumo. | Promoción iguala tarifas, urgencia explícita o tarifa desconocida. |
| R03 | Repetición verificable de contexto voluminoso irrelevante para una tarea distinta. | Probar un hilo nuevo con resumen suficiente. | Contexto necesario, caché/compactación desconocidas o conclusión basada solo en longitud del chat. |
| R04 | Reintentos que corrigen repetidamente el mismo formato ausente del encargo inicial. | Definir formato, ejemplo y criterio de éxito al principio. | Fallos del modelo/herramienta, cambios legítimos de objetivo o simple similitud textual. |
| R05 | Agentes con objetivos y trabajo efectivamente duplicados. | Consolidar tareas o fijar responsabilidades distintas. | Revisiones independientes solicitadas o agentes con funciones diferentes. |
| R06 | Consulta mecánica resoluble mediante función local determinista. | Ofrecer una transformación local, si existe y preserva los requisitos. | La tarea exige interpretación, acceso externo o verificación especializada. |

R01 y R02 son prioritarias. R03–R06 pueden necesitar datos o evaluación adicional y deben permanecer desactivadas cuando no cumplan sus requisitos. Un título de conversación por sí solo no basta para juzgar el uso.

Las reglas de tarea son hipótesis propias de la aplicación. Aunque citen documentación, no deben presentarse como una certificación de OpenAI. Su confianza debe apoyarse en datos y, cuando proceda, validación de la clasificación.

### 9.3 Evaluación de alternativas

En una entrega posterior, el usuario puede seleccionar un ejemplo para comparar dos configuraciones. Mostrar coste aproximado antes de ejecutar; ejecutar únicamente por una acción explícita. No repetir automáticamente su historial.

Usar requisitos de éxito definidos antes de ver resultados, casos representativos y evaluación determinista cuando exista: tests, formato JSON válido, conservación de datos o coincidencia en transformaciones mecánicas. Para traducción o redacción, usar revisión ciega o rúbrica explícita; un único LLM juez no demuestra equivalencia general.

Registrar versión, prompt, configuración, repeticiones, costes, resultados y límites. No modificar código ni archivos del usuario para probar alternativas; aislar evaluaciones. Un ahorro positivo solo es útil si la calidad cumple el objetivo. Un modelo ligero que falla y obliga a reintentar puede resultar más caro.

### 9.4 Reglas de tono

El roast se dirige a decisiones de uso y mantiene el control en manos del usuario. No inferir diagnósticos, dependencia o personalidad; no usar problemas médicos, duelo, relaciones o temas privados como material humorístico. Una consulta breve puede ser valiosa por accesibilidad o esfuerzo personal, por lo que su brevedad no basta para calificarla de innecesaria.

No llamar vago o estúpido al usuario. No castigar el gasto alto cuando existe trabajo útil. Permitir excluir conversaciones, descartar una recomendación como incorrecta y apagar el humor conservando los consejos.

## 10. Cálculo de alternativas y gráficos de ahorro

Mantener cuatro contabilidades separadas:

| Métrica | Significado | Uso permitido |
| --- | --- | --- |
| Cuota | Porcentaje/puntos de un límite de cuenta concreto. | Planificación hasta el reset; atribución solo si existe soporte. |
| Créditos | Unidad de consumo de una modalidad concreta. | Comparaciones con la tarifa y condiciones correspondientes. |
| Dinero facturado | Importe realmente cobrado o comunicado en un contexto de facturación. | Etiquetar `Gasto registrado`; indicar si solo es una estimación del proveedor. |
| Equivalente API | Escenario a precios API para volúmenes observados o estimados. | Ilustrar diferencias, sin presentarlo como factura ni ahorro de la suscripción. |

Para tokens normalizados como categorías no solapadas:

`cost = (uncachedInput * inputRate + cachedRead * cachedReadRate + cacheWrite30m * cacheWrite30mRate + cacheWrite12h * cacheWrite12hRate + output * outputRate) / 1_000_000 + separatelyBilledTools`

El adaptador debe documentar si los tokens de caché están incluidos en el input y si los de razonamiento están incluidos en output. No añadirlos dos veces. Las categorías exactas dependen de la modalidad. No asumir cargos de escritura de caché de API en Codex con suscripción.

Con los mismos volúmenes, el escenario alternativo compara **tarifas**, no reproduce el comportamiento del modelo. Los tokens de salida, razonamiento, herramientas y caché podrían cambiar. Si se simulan cambios de volumen, declarar las hipótesis y ofrecer rango de escenarios; no llamarlo intervalo estadístico sin un modelo validado.

`potentialDifference = observedComparableCost - alternativeScenarioCost`. Si es negativo, mostrarlo como mayor consumo alternativo. Si falta un componente decisivo, devolver `not_estimable` en lugar de tratarlo como cero.

El mini gráfico usa barras horizontales con el mismo origen y unidad:

- `Recorded usage` o `Estimated API equivalent`, según el origen real.
- `Alternative scenario` con tramado o estilo diferenciado.
- `Potential difference` y nota de método.

Los títulos de gráficos están en inglés. El texto explicativo de la tarjeta puede estar en español.

Si no hay cifra defendible, sustituir el gráfico cuantitativo por una comparación de configuración y `Ahorro no cuantificable con estos datos`. Evitar un porcentaje decorativo.

**No sumar oportunidades solapadas.** Una recomendación de cambiar modelo y otra de reducir velocidad sobre el mismo turno pueden compartir ahorro. Calcular un escenario conjunto para el total o mostrar oportunidades por separado sin agregarlas. Nunca compensar automáticamente el gasto del roast con el supuesto ahorro.

## 11. Obtención de datos: arquitectura por adaptadores

Una web abierta en cualquier navegador puede representar datos importados. No obtiene automáticamente acceso a las sesiones o al disco de todos los dispositivos. Separar visualización y captura desde el comienzo.

| Adaptador | Qué debe investigar/aportar | Límite y comportamiento alternativo |
| --- | --- | --- |
| Demo | Datos sintéticos coherentes para todas las pantallas. | Distintivo Demo permanente; nunca mezclarlos con la cuenta real. |
| Manual | Porcentaje, instante, reset y tipo de ventana introducidos por el usuario. | Solo permite histórico desde las lecturas y un ritmo con cobertura limitada. |
| Importación ChatGPT | Conversaciones JSON de exportaciones actuales y anteriores, validando el formato real. | No implica cuota exacta, costes ni modelo efectivo disponible para todos los mensajes. |
| Codex local | Límites mediante app-server si están disponibles; eventos de sesiones con tokens y modelo. | Versión y proveedor importan. Agregados de cuenta no atribuyen por sí solos consumo a un hilo. |
| Extensión de navegador | Actividad observada en ChatGPT web y lecturas accesibles en la sesión autorizada. | No cubre automáticamente desktop, móvil ni periodos anteriores. Integración experimental si depende de estructuras internas. |
| Conector oficial futuro | API o exportación documentada que cubra cuota y uso cuando exista. | No inventar endpoints ni asumir un OAuth de analíticas personales. |

### 11.1 Primera investigación técnica obligatoria

Codex debe registrar en `docs/data-feasibility.md`:

1. Versión instalada de Codex, sistema operativo y método de acceso disponible.
2. Qué lectura de cuota devuelve app-server, para qué identidad/workspace/proveedor y con qué ventanas.
3. Qué contienen realmente las sesiones seleccionadas y cómo se relacionan los tokens con los turnos.
4. Qué cobertura existe de Chat, Work desktop, Codex local y tareas cloud.
5. Si los totales incluyen agentes, imágenes, herramientas o actividad de fondo.
6. Qué campos permiten separar modelos, conversaciones y ciclos, y cuáles no.
7. Forma de continuar cuando algo no sea accesible: importación, lectura manual o dato no disponible.

Si solo está disponible un entorno cloud de GitHub, no tiene acceso al ordenador del usuario. En ese caso implementar y validar los adaptadores con fixtures sintéticos y una guía de ejecución local; declarar que la verificación real queda pendiente. No fabricar una captura real ni paralizar la interfaz por esa limitación.

No generar mensajes de pago a ChatGPT para comprobar la captura. No comprar resets, cambiar ajustes de cuenta o ejecutar tareas de prueba que gasten cuota sin que el usuario lo solicite.

### 11.2 Colector local y web

Propuesta inicial: un servicio local pequeño ofrece la misma interfaz web y una API de solo lectura para el dashboard, con SQLite para snapshots y eventos. Arranca escuchando únicamente en loopback. Puede ejecutarse en el Mac de trabajo y posteriormente en el Mac mini mediante copia/importación de datos y configuración portable.

La web sin colector funciona con demo, importaciones y datos locales en IndexedDB. El acceso desde otro dispositivo requiere instalar su colector/importar datos, o una función posterior de conexión remota autenticada. No exponer el servicio a Internet ni asumir que un móvil puede acceder a `localhost` del Mac.

El colector usa permisos explícitos para carpetas seleccionadas; no escanea todo el disco. Para Codex, preferir interacción con su mecanismo de autenticación existente; no pedir que se copie un bearer token, no leer/exportar credenciales en el frontend y no implementar un proxy genérico de peticiones autenticadas.

API local con validación de `Host` y `Origin`, autenticación de sesión propia y protección de mutaciones. Sin CORS abierto. Un eventual adaptador de navegador requiere permisos mínimos y un protocolo explícito con el colector; no asumir interoperabilidad entre navegadores.

### 11.3 Frecuencia y coste de captura

Objetivo inicial: snapshots cada 60–120 segundos con la app activa, sujeto a las restricciones de la fuente; lectura incremental por eventos cuando sea posible. Sin múltiples peticiones idénticas desde varias ventanas. Backoff ante errores y 429; suspensión o baja frecuencia en inactividad. `Actualizar` no debe disparar un prompt al modelo.

La captura de metadatos y las reglas locales no requieren LLM. El roast inicial puede redactarse con plantillas. El modo LLM es opcional, bajo demanda, con caché por periodo/huella de datos/versión de reglas, y con registro separado de su propio coste si es observable.

## 12. Modelo de datos y conciliación

Entidades mínimas:

| Entidad | Campos esenciales |
| --- | --- |
| `AccountContext` | ID local, proveedor, workspace, plan conocido/desconocido, dispositivo y contexto de facturación. |
| `QuotaSnapshot` | ID de límite, cuenta, instante observado, porcentaje consumido, reset, duración y semántica de ventana, fuente, frescura. |
| `QuotaCycle` | Cuenta/límite, inicio conocido o desconocido, reset, causa de cambio, política y capacidad si se conocen. |
| `UsageEvent` | ID de origen, instante de actividad e ingesta, conversación, tarea/agente/padre, experiencia, modelo, esfuerzo, velocidad, tokens, créditos, cuota atribuida cuando exista. |
| `Conversation` | ID local y de origen, título opcional/alias, cuenta, cobertura temporal y referencias de contenido. |
| `Evidence` | Hecho, procedencia, método, cobertura, precisión, fuentes y condiciones aplicables. |
| `Recommendation` | Regla y versión, eventos afectados, evidencia, alternativa, confianza, evaluación y estado de descarte. |
| `RoastReport` | Periodo absoluto y zona, recomendaciones seleccionadas, contenido, versiones y huella de entrada. |
| `PolicyBundle` | Esquemas, modelos, alias, precios, políticas de cuota, reglas, fuentes y fechas efectivas. |

Separar `observed_at` de `ingested_at`. Una conversación puede cambiar de modelo o experiencia. Un agente puede tener múltiples pasos. Ninguna de esas entidades se equipara automáticamente a un mensaje o a una unidad facturable.

Cada métrica lleva `provenance = provider_reported | locally_observed | user_entered | estimated | scenario`, además de unidad, fuente y estado de cobertura. `provider_reported` no significa que el proveedor afirme exactitud absoluta.

Normalización y conciliación:

- IDs estables para que reimportar un archivo no duplique consumo.
- Distinguir contadores acumulados de incrementos. Preferir deltas de acumulados de una misma serie; detectar reinicios y compactaciones. No sumar todas las copias de `last_token_usage`.
- Evitar que un mismo evento capturado por extensión e importación cuente dos veces. Si no existe un ID común fiable, no fusionar por similitud como si fuera certeza; mantener fuentes excluyentes para el agregado y registrar el conflicto.
- Totales de padre e hijos deben declarar si incluyen descendientes. No sumar un padre inclusivo y sus hijos.
- Un snapshot global puede incluir otros dispositivos y trabajo concurrente. La proximidad temporal a un turno no demuestra atribución.
- Conservar Sin atribuir cuando el total global excede lo atribuible. Si la suma atribuida supera el total comparable, marcar conflicto y no corregirlo silenciosamente mediante escalado proporcional.
- No enlazar cuentas diferentes por compartir un directorio. Históricos sin identidad segura permanecen sin asociar hasta que el usuario los identifique.
- Modelos o campos desconocidos no deben romper importación: conservar identificador, mostrar Desconocido y excluir cálculos que requieran tarifas ausentes.
- No guardar automáticamente los JSON brutos si pueden contener contenido o secretos. Mantener metadatos normalizados; un modo de diagnóstico local debe ser optativo y saneado.

## 13. Catálogo reutilizable y actualización de reglas

La lógica cambiante debe ser datos versionados, con validación mediante JSON Schema/Zod. Propuesta de archivos:

| Archivo | Responsabilidad |
| --- | --- |
| `config/models.json` | Identificadores, nombres, alias temporales, capacidades y experiencias compatibles. |
| `config/rate-cards.json` | Precios API, créditos y multiplicadores por modalidad/plan/velocidad/contexto, con vigencias. |
| `config/quota-policies.json` | Ventanas, agrupaciones de cuota y reglas publicadas; valores desconocidos explícitos. |
| `config/recommendation-rules.json` | Requisitos, exclusiones, alternativas y fuentes de cada detector. |
| `config/roast-templates.es.json` | Punchlines y explicación parametrizada; no contiene precios ni porcentajes fijos. |
| `config/sources.json` | URLs oficiales, fecha de verificación, alcance y huella de contenido cuando se capture. |
| `config/schemas/` | Contratos verificables y reglas de compatibilidad. |

Cada registro incluye `id`, `version`, `source_ids`, `verified_at`, `effective_from`, `effective_to`, `scope` y `status`. Usar `null` para lo desconocido y `requires_verification` donde corresponda. La fecha de consulta no demuestra cuándo entró en vigor una tarifa; `effective_from` debe permanecer desconocido si la fuente no lo documenta.

Precedencia: condiciones de plan/workspace → modalidad de facturación → modelo → velocidad → promoción/contexto, con resolución determinista. Rechazar vigencias o condiciones contradictorias. La promoción no debe aplicarse a planes distintos solo por coincidir el modelo.

Los coeficientes de descuento de cuota de una suscripción no se derivan de tarifas API ni de precios de créditos adicionales. Mantenerlos desconocidos si no hay una base válida. Los valores inferidos de logs, si se investigan más adelante, son estimaciones locales con metodología, nunca ponderaciones oficiales.

Proceso para actualizar:

1. Leer las fuentes oficiales y registrar qué cambió y a qué cuentas afecta.
2. Modificar el catálogo y su versión, sin tocar componentes de UI.
3. Validar identificadores, unidades, condiciones, vigencias y valores.
4. Ejecutar fixtures de cálculos y reglas; revisar impacto sobre recomendaciones.
5. Publicar una release del catálogo o incluirla en una release de la aplicación.
6. Mantener la versión anterior como último catálogo válido y permitir reversión.

Históricos: un evento utiliza la política vigente en su fecha, si se conoce. No volver a tasar el pasado con el precio actual de forma silenciosa. Una comparación a precios actuales debe titularse como tal. Cada informe conserva las versiones usadas para poder reproducirlo.

La aplicación funciona sin conexión con el catálogo incluido. Una comprobación futura de actualizaciones puede avisar o preparar un diff; no activar automáticamente políticas extraídas por un LLM. Validar origen, esquema y versión de cualquier paquete remoto. Establecer caducidad por registro; una tarifa vencida bloquea nuevas comparaciones cuantitativas, pero conserva informes históricos.

**Archivo adjunto de arranque:** `RoastMyTokens-Policy-Seed.json` ilustra un paquete de políticas. Contiene referencias oficiales y dos tarifas de créditos verificadas como fotografía de la consulta. No es un catálogo completo ni incluye una equivalencia universal a cuota semanal. Codex debe dividirlo en los archivos anteriores y validar vigencias y acceso antes de habilitar cálculos.

## 14. Tecnología y estructura del repositorio

Propuesta implementable: TypeScript de extremo a extremo; React + Vite para la web; SVG para el indicador y gráficos, o una biblioteca pequeña accesible; Node LTS compatible para el colector; SQLite local; IndexedDB en modo autónomo; validación Zod o equivalente. Fijar versiones disponibles al crear el repositorio y guardar lockfile. No considerar estas elecciones requisitos inmutables si el entorno exige una alternativa justificada.

Estructura sugerida:

```text
apps/web/
apps/collector/
packages/domain/
packages/analytics/
packages/recommendations/
packages/policies/
packages/adapters/
config/
fixtures/synthetic/
docs/PRODUCT_SPEC.md
docs/data-feasibility.md
docs/data-contract.md
docs/limitations.md
docs/UPDATING_POLICIES.md
docs/PRIVACY.md
AGENTS.md
README.md
LICENSE
.github/workflows/ci.yml
```

Evitar crear paquetes vacíos solo para cumplir este árbol: empezar con los módulos que necesite la primera entrega. El motor de cálculo y políticas debe ser independiente de React y de un colector concreto.

Licencia inicial propuesta para el código propio: MIT. Conservar licencias y atribuciones de dependencias. La documentación referenciada se enlaza y resume; no copiarla íntegramente dentro del proyecto.

No es necesario un modelo de IA para construir la demo funcional de roast. La futura redacción mediante LLM consume un objeto estructurado ya calculado, trata las conversaciones como datos no confiables y no recibe secretos ni instrucciones ejecutables. Validar salida contra esquema y rechazar números no presentes en el objeto de evidencia. Renderizar texto de forma segura, sin HTML de conversaciones.

## 15. Privacidad, uso en pantallas y portabilidad

- Modo inicial de metadatos: no almacenar texto completo para mostrar cuota o evolución.
- Para analizar contenido: seleccionar conversaciones y mostrar qué datos se procesan y dónde. Modo local sin envío por defecto.
- Si se activa un proveedor LLM externo, mostrar la carga que se enviará o su resumen saneado y separar esa autorización de conectar el colector.
- Privacidad de pantalla: ocultar títulos, snippets y enlaces en el monitor auxiliar; conservar cifras y alias.
- Borrar datos, revocar conexión y exportar metadatos desde ajustes.
- Política inicial propuesta: 90 días de metadatos, configurable; contenido sin persistencia por defecto. Los informes pueden guardarse localmente por decisión del usuario.
- Exportar/importar datos normalizados y configuración con versión, para migrar entre Macs. Excluir credenciales y requerir reconectar el colector en el nuevo dispositivo.
- Nada de analítica de terceros ni telemetría de conversaciones en la primera versión.
- `.gitignore` debe excluir bases de datos reales, exports, credenciales, logs privados y configuración personal. Fixtures públicos exclusivamente sintéticos.
- Una PWA sin conexión muestra sus últimos datos con fecha; no presenta cuota cacheada como lectura en vivo. El service worker no cachea respuestas sensibles del colector.

## 16. Secuencia de implementación

### Entrega 0 — Base verificable

- Incorporar esta especificación como `docs/PRODUCT_SPEC.md` y crear instrucciones de repositorio.
- Registrar la matriz de viabilidad de datos, incluyendo limitaciones del entorno.
- Definir contratos, unidades, ciclos, procedencia y catálogo validado.
- Crear fixtures sintéticos: uso normal, próximo a agotamiento, pocos datos, reset anticipado, varias cuentas, agentes incluidos, huecos y modelo desconocido.

**Salida:** base ejecutable y limitaciones documentadas. No detener el trabajo esperando que todas las fuentes sean accesibles.

### Entrega 1 — Dashboard completo con demo e importaciones iniciales

- Implementar resumen, círculo, consejo de ritmo, evolución desplegable y rankings con los cuatro periodos.
- Implementar modo compacto y ampliado, selector de cuenta y estados vacíos.
- Añadir lecturas manuales persistentes y primera importación que el formato real permita.
- Crear README con instalación, comandos reales y explicación de las unidades.

**Salida:** aplicación utilizable con datos sintéticos o lecturas/importaciones, con el origen visible.

### Entrega 2 — Captura real de la primera fuente viable

- Colector local de solo lectura y persistencia de snapshots/eventos.
- Implementar primero el adaptador verificable, previsiblemente Codex local, sin prometer cobertura de Work/Chat desktop hasta comprobarla.
- Reconciliación, deduplicación, histórico incremental y estado de conexión.
- Documentar qué datos proceden del servidor y cuáles del dispositivo.

**Salida:** al menos una fuente real verificada localmente, o integración preparada con fixtures y validación local explícitamente pendiente si Codex trabaja exclusivamente en cloud.

### Entrega 3 — Roast útil

- Motor de reglas con requisitos y abstenciones.
- Roast bajo demanda con periodos, tarjetas, evidencia y consejos concretos.
- Gráficos alternativos únicamente cuando el escenario pueda cuantificarse.
- Plantillas locales de humor, exclusiones y registro de opiniones del usuario.

**Salida:** cada roast puede rastrearse hasta sus datos, regla y fuente; no depende de inventar ahorro.

### Entrega 4 — Cobertura y evaluación

- Extensión para ChatGPT web si resulta viable, con su alcance explícito.
- Evaluación voluntaria de configuraciones alternativas.
- Mejoras del pronóstico según patrones de actividad y datos disponibles.
- Actualización de catálogos con diff y reversión.
- PWA, guía de pantalla auxiliar y pruebas en dispositivos/navegadores de destino.

Sincronización remota y distribución en tiendas quedan para una entrega posterior; no son necesarias para validar el producto.

## 17. Criterios de aceptación

| ID | Condición observable |
| --- | --- |
| A01 | El resumen cabe en 1024 × 600 con gráfico plegado, sin desplazamiento horizontal y con Roast me visible. |
| A02 | En móvil y ventana pequeña no se solapan cifras, controles o etiquetas. |
| A03 | El porcentaje coincide con la fuente seleccionada, indica consumido/restante y conserva fecha de lectura. |
| A04 | Reset y periodos respetan Europe/Madrid y cambios de horario; un reset anticipado crea el segmento correspondiente. |
| A05 | Las cuatro vistas temporales cambian tanto gráfico como ranking y explican periodos parciales. |
| A06 | Los consejos de ritmo reproducen los ejemplos matemáticos y se abstienen con datos insuficientes. |
| A07 | Un límite de cinco horas más restrictivo aparece aunque quede cuota semanal. |
| A08 | No se suman porcentajes de diferentes ventanas ni se representa reparto de tokens como reparto de cuota. |
| A09 | Agentes y padres no se contabilizan dos veces; el residual o conflicto queda visible. |
| A10 | Reimportar datos o recibir repetido un evento de tokens no aumenta los totales. |
| A11 | El ranking por conversación usa consumo del periodo, sin atribuir el total histórico completo a cada día. |
| A12 | Cada roast tiene punchline, contexto, consejo y evidencia, o explica por qué no existe hallazgo. |
| A13 | Sin contenido suficiente, no se emiten juicios sobre tareas basados solo en títulos. |
| A14 | Ninguna tarjeta presenta equivalente API como dinero pagado por una suscripción. |
| A15 | Cada gráfico alternativo indica unidad, hipótesis y estado de calidad no evaluada cuando corresponda. |
| A16 | Cambiar un modelo o una tarifa en el catálogo validado modifica escenarios sin editar React. |
| A17 | Tarifas anteriores siguen disponibles para históricos; registros vencidos no generan ahorro actual. |
| A18 | Sin API key funciona el dashboard, la demo y el roast por plantillas. |
| A19 | El usuario puede ocultar títulos, excluir una conversación y borrar sus datos. |
| A20 | El repositorio público contiene únicamente datos sintéticos y configuración pública. |

## 18. Validación técnica

Pruebas necesarias por el riesgo de emitir consejos cuantitativos incorrectos:

- Unitarias del ritmo, reservas, ventanas, divisiones por cero, snapshots redondeados y resets.
- Tests de zona horaria, horario de verano y límites de intervalos.
- Parsers con fixtures de múltiples versiones, contadores acumulados y eventos repetidos.
- Conciliación de fuentes, agentes incluidos/excluidos y cuentas separadas.
- Tarifas: categorías de tokens no solapadas, promociones, precios históricos, vigencias desconocidas y errores por datos ausentes.
- Recomendaciones: casos positivos y, especialmente, abstenciones con tareas complejas, contexto incompleto o supuestos no probados.
- Escenarios de ahorro solapados: asegurar que el total no suma dos veces la misma oportunidad.
- Integración de importación → agregado → gráfica → roast.
- Recorrido de UI en las dimensiones objetivo, navegación por teclado, estados sin datos, desactualizados y desconectados.

CI debe ejecutar validación de catálogo, tipos, tests y build. Las pruebas no usan cuentas reales ni llamadas de pago. Añadir un pequeño conjunto de contratos de adaptadores para detectar cambios sin depender de APIs privadas en CI.

Objetivo de rendimiento inicial: dashboard fluido con 100.000 eventos sintéticos y consultas agregadas; importar en un worker o por streaming cuando haga falta. Medir antes de optimizar. En modo compacto no ejecutar polling de IA ni animaciones en bucle.

## 19. Primer mensaje para Codex en el repositorio

Copiar este bloque tras añadir el documento y el archivo de políticas al repositorio:

```text
Build RoastMyTokens in this repository using docs/PRODUCT_SPEC.md as the product specification. The attached policy seed is an initial reference, not a complete or universally applicable rate card.

Start by inspecting the repository and any existing AGENTS.md. Preserve existing work. Record data-source feasibility and uncertainty, then implement the first usable vertical slice: a responsive compact dashboard, deterministic analytics, explicit demo/manual data modes, period filters, rankings, and evidence-based roast templates.

Continue implementing and testing rather than stopping at a plan. Isolate real-data adapters from the UI. If this environment cannot access my local Codex installation or authenticated account, implement against synthetic contract fixtures and provide exact local verification steps; do not claim a live connection or invent missing usage data.

Keep quota percentages, credits, billed money and API-equivalent scenarios separate. Never infer subscription quota weights from API prices. Do not double-count agent usage or repeated cumulative token events. Unknown data must remain unknown. Recommendations must distinguish documented guidance, app inference, and evaluated results.

Keep model mappings, rates, plan conditions and recommendation rules in validated versioned configuration. Verify applicable official sources before activating quantitative comparisons. The initial UI is Spanish; all code comments, logs, test descriptions and chart titles must be English.

Use the implementation milestones and acceptance criteria in the specification. Finish each slice with relevant tests, a working run command, updated documentation, and a concise statement of what is functional and what still needs real-data validation. Do not purchase resets, run paid experiments, publish, or expose local data services as part of setup.
```

## 20. Fuentes consultadas

Todas consultadas el 4 de diciembre de 2026. Volver a comprobar las páginas al implementar: el contenido, la disponibilidad y las condiciones pueden cambiar.

| ID | Fuente oficial | Uso en la aplicación |
| --- | --- | --- |
| S1 | [Understanding ChatGPT and Codex usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits) | Transición de cuota y factores de consumo. |
| S2 | [Managing usage with GPT-6 Astra in Work and Codex](https://help.openai.com/en/articles/20001516-managing-usage-with-gpt-6-astra-in-work-and-codex) | Ventanas, resets y ausencia de equivalencia fija a mensajes. |
| S3 | [ChatGPT Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex) | Experiencias, ajustes, acceso y velocidad. |
| S4 | [Paid weekly Work and Codex rate limit resets](https://help.openai.com/en/articles/20001507-paid-weekly-work-and-codex-rate-limit-resets) | Cambios del ciclo tras reset adquirido. |
| S5 | [Reviewing Work and Codex usage and using Personal Analytics](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop) | Analíticas, disponibilidad y posibles omisiones. |
| S6 | [Exporting your ChatGPT history and data](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) | Exportación y límites de disponibilidad. |
| S7 | [openai/codex — app-server README](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | Consulta de límites y contexto del proveedor; fijar commit al implementar. |
| S8 | [openai/codex — rollout tests](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/tests.rs) | Referencia de formatos de eventos; fijar commit al implementar. |
| S9 | [openai/codex — issue 14489](https://github.com/openai/codex/issues/14489) | Caso de eventos de tokens repetidos; comprobar estado y versiones afectadas. |
| S10 | [Codex pricing / ChatGPT Learn pricing](https://learn.chatgpt.com/docs/pricing) | Tarifas de créditos y condiciones de uso; no equivale a capacidad semanal. |
| S11 | [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) | Libro separado de precios API. |
| S12 | [Reasoning best practices](https://developers.openai.com/api/docs/guides/reasoning-best-practices) | Principios de selección; contiene ejemplos de familias anteriores. |
| S13 | [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) | Cautelas sobre reutilización de contexto y tarifas de caché. |
| S14 | [GPT-6 and other models in ChatGPT](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt) | Alias, thinking y disponibilidad por experiencia. |

## 21. Instrucciones que debe conservar AGENTS.md

Al iniciar el repositorio, Codex debe crear o integrar estas reglas en AGENTS.md, sin borrar instrucciones existentes:

```text
Implement the product described in docs/PRODUCT_SPEC.md through working, tested slices.
Keep domain analytics independent from UI and source adapters.
Use English for code comments, logs, chart titles, and test descriptions.
Treat quota, credits, billed currency, and API-equivalent estimates as distinct units.
Never invent unavailable measurements, account access, tariff validity, or quality equivalence.
Keep provider facts and model policies in validated versioned configuration with sources.
Preserve historical policy versions and original usage provenance.
Avoid double counting across sources, cumulative counters, parent tasks, and agents.
Use synthetic fixtures only in the public repository. Never commit user exports or credentials.
Keep collectors read-only and bound to loopback by default.
Do not run paid model evaluations or change account billing as part of automated checks.
Report real-data verification limits explicitly and keep useful independent work moving.
```
