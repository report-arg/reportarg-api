# Instrucciones para agentes — ReportARG API

Este archivo se aplica a todo el repositorio. Antes de editar, revisá la solicitud, el estado de la rama, los archivos relacionados y la documentación de dominio. No ejecutes migraciones o cambios sobre una base de datos compartida como parte de una comprobación rutinaria.

## Principios fundamentales de desarrollo para agentes

1. **Consulta obligatoria ante decisiones:** Si se presenta una bifurcación técnica, funcional o de diseño en la implementación, **preguntar siempre al usuario** y presentar las opciones claras con sus pros y contras. **NUNCA asumir, adivinar ni elegir por cuenta propia**.
2. **Economía de código y síntesis:** Los cambios deben ser los mínimos y necesarios. Si un bloque o archivo de 200 líneas puede resolverse con 50 líneas legibles, declarativas y limpias, se debe reescribir y simplificar. Menor cantidad de código bien estructurado reduce drásticamente la superficie de fallos.
3. **Alcance estricto (no hacer de más):** Cada línea que cambia debe estar estrictamente justificada por lo pedido por el usuario. Queda prohibido aplicar modificaciones cosméticas colaterales o refactorizaciones fuera de alcance.
4. **Desarrollo responsive y accesible:** Toda interfaz o ajuste visual debe ser 100% responsive (mobile, tablet, desktop) y accesible sin desbordamientos horizontales.
5. **Modularidad y responsabilidad única:** Evitar archivos monolíticos. Diseñar módulos, funciones y componentes desacoplados, reutilizables y con una única responsabilidad clara.
6. **Verificación y no regresión:** Comprobar siempre que los cambios pasen las pruebas correspondientes y no rompan contratos vigentes ni flujos existentes antes de dar por finalizada la tarea.

## Contexto y fuentes

La API usa Express, CommonJS y MySQL mediante `mysql2`. El código está organizado respetando la siguiente jerarquía de arquitectura en capas: **Routes → Controllers → Services (cuando corresponda) → Models → DB**. Para lógica e infraestructura transversal se utilizan `src/services/`, `src/middlewares/` y `src/config/`.

Consultá según el cambio:

- `docs/arquitectura_y_reglas.md`: ciudad, instituciones y reglas generales.
- `docs/sprint4_reclamos.md`: alcance y decisiones del módulo de reclamos; verificá el estado real en código antes de dar una historia por implementada.
- `migrations/REGLAS_MIGRACIONES.md`: flujo de esquemas y entornos.
- `src/app.js`: montaje de rutas y protección del prefijo `/api/admin`.
- `src/middlewares/authMiddleware.js` y `src/constants/roles.js`: autenticación y roles.
- `src/constants/publication.js`: constantes de publicaciones, categorías, estados y eventos.
- El frontend de ReportARG: consumidores de los contratos de la API.

## Reglas territoriales e institucionales

Antes de modificar registro, autenticación, ciudades, instituciones, permisos, reclamos, comunicados o navegación territorial, debes leer `docs/arquitectura_y_reglas.md`.

Reglas breves:
- No asumir que residencia, `usuarios.id_ciudad` y ciudad seleccionada son lo mismo.
- Ciudad seleccionada no concede permisos.
- No asumir que institución verificada posee todas las capacidades.
- No asumir que una capacidad concede categorías.
- No implementar autorización únicamente en frontend.
- No hardcodear Viale, `id_ciudad = 1`, Municipalidad de Viale, ni IDs de categorías/instituciones.
- Las reglas de permisos y territorialidad deben validarse en backend.

## Reglas de implementación

1. Trabajá en la rama indicada y preservá cambios ajenos. No mezcles una modificación de dominio con una refactorización general innecesaria.
2. Protegé cada endpoint según su operación. Aplicá `verifyToken` y la autorización de rol correspondiente en las rutas; comprobá además propiedad, institución asignada y visibilidad donde corresponda. Un control en el frontend no sustituye la autorización del backend.
3. Derivá identidad, rol, ciudad e institución del contexto autenticado (`req.user`) y de consultas confiables. No aceptes `id_usuario`, `id_ciudad` o `id_institucion` enviados por el cliente como autoridad para acceder o modificar datos.
4. Mantené el aislamiento por ciudad en feed, reclamos, comunicados, mapa y consultas institucionales. No fijes Viale ni `id_ciudad = 1` en la lógica de ejecución; el backfill histórico no es una regla de negocio.
5. Conservá la separación entre reclamos y comunicados. Los reclamos privados no deben aparecer en consultas públicas, mapas ni respuestas para usuarios sin permiso.
6. Para reclamos, respetá la máquina de estados, las reglas de edición, cancelación, reapertura e historial que estén implementadas y documentadas. Consultá el código actual antes de modificar una transición. No inventes permisos o estados nuevos.
7. La asignación de una institución depende de ciudad y categoría, con respaldo en la institución principal de esa misma ciudad. Reutilizá `src/modules/reclamos/services/asignacionService.js`; no dupliques la búsqueda en controladores.
8. Usá consultas parametrizadas. Si una operación modifica varias tablas que deben permanecer consistentes, evaluá una transacción y asegurá rollback ante error. Registrá los eventos de historial exigidos por el flujo.
9. Conservá los contratos de respuesta existentes o actualizá de forma coordinada sus consumidores. No cambies nombres de campos, rutas o semántica de errores sin revisar frontend, pruebas y documentación.
10. Validá entradas en el servidor y devolvé mensajes adecuados sin exponer credenciales, tokens, detalles SQL ni datos privados en respuestas o logs.
11. **Consistencia de firmas:** Si modificás la firma de un método en los modelos de un módulo (por ejemplo, agregando un nuevo filtro o parámetro), es obligatorio que revises todos los controladores que lo invocan para asegurarte de que estén enviando los argumentos correctamente. Un parámetro olvidado en el controlador puede romper silenciosamente la consulta.
12. **Uso de Constantes:** Evitá hardcodes de reglas de negocio. Usá las constantes y el módulo `businessRules` cuando corresponda. No dupliques reglas.
13. **Manejo de Errores y DB:** Mantené el manejo centralizado de errores usando `next(err)`. No expongas errores internos al cliente. Evitá sentencias SQL directas en Controllers o Services, con la única excepción de coordinar el objeto `connection` para transacciones donde esté estrictamente justificado.

## Base de datos y pruebas

Cualquier agente que modifique el esquema de la BD o inserte/modifique datos maestros **DEBE**:
1. Revisar las migraciones existentes en `/migrations`.
2. Crear un archivo SQL nuevo, secuencial y descriptivo (ej: `011_...`).
3. **NUNCA** editar una migración que ya fue aplicada. Si algo necesita arreglo, se crea una nueva migración.
4. **NUNCA** ejecutar la migración automáticamente en Producción.
5. **NUNCA** incluir la sentencia `INSERT INTO schema_migrations` dentro del propio archivo `.sql`. El contenido de la migración y el mecanismo de registro deben estar estrictamente separados.
6. Informar al usuario los pasos manuales necesarios para aplicar la migración en cada ambiente, recordando ejecutar primero el archivo `.sql` y, si es exitoso, ejecutar manualmente el `INSERT` en `schema_migrations`, siguiendo la guía en `migrations/REGLAS_MIGRACIONES.md`.

Para cambios de comportamiento, agregá o ajustá pruebas significativas, especialmente de permisos, privacidad, ciudad y transiciones de reclamos. El comando disponible es:

```bash
npm test
```

`npm test` ejecuta primero la generación de documentación y luego Jest. Informá si una prueba necesita servicios o variables de entorno que no están disponibles. Al entregar, detallá el contrato afectado, las pruebas ejecutadas, las migraciones preparadas o ejecutadas y cualquier cambio que deba coordinarse con el frontend.

## Idioma y comunicación

- Escribí siempre en español los comentarios de código, mensajes de commit, descripciones de PR, respuestas, documentación y cualquier otra redacción.
- Conservá en inglés los nombres técnicos, APIs, comandos, archivos e identificadores cuando lo requiera la tecnología o sea la convención existente del proyecto. No renombres elementos solo para traducirlos.
- Explicá las decisiones relevantes y las limitaciones con lenguaje claro. Distinguí lo implementado, lo verificado y lo pendiente.
- **Prohibición estricta en respuestas hacia la UI:** **NUNCA** incluyas identificadores de tickets (ej. `ADMIN-01`, `CITY-01`, `CITY04–CITY05`, `HU-xx`), sprints ni etapas internas de desarrollo en mensajes de respuesta (`mensaje` / `error`) destinados a mostrarse en la interfaz de usuario. Explicá siempre la regla o motivo en lenguaje funcional de producto.

## Documentación

- Revisá si los cambios requieren actualizar el `README.md` y hacelo cuando cambien la instalación, configuración, comandos, rutas principales o funcionamiento descrito.
- Actualizá `docs/arquitectura_y_reglas.md` del backend cuando cambien decisiones de arquitectura, reglas generales, permisos o contratos entre frontend y backend.
- Actualizá `docs/sprint4_reclamos.md` cuando el cambio afecte reglas o comportamientos del módulo de reclamos.
- Evitá duplicar explicaciones en varios documentos: mantené una fuente principal y enlazala desde los demás.
- Si la documentación contradice el código, identificá la diferencia y resolvela según la tarea y las decisiones confirmadas. No cambies una regla de negocio solo para hacerla coincidir con una implementación.
- No describas como implementada una funcionalidad que todavía sea una propuesta.

## Calidad y mantenimiento

- Reutilizá componentes, servicios, constantes y utilidades existentes antes de crear otros equivalentes.
- Separá responsabilidades y extraé código compartido cuando exista repetición real. Evitá abstracciones innecesarias.
- Conservá las convenciones del proyecto y evitá cambios masivos de formato o nombres ajenos a la tarea.
- Agregá dependencias únicamente cuando aporten una solución necesaria y no exista una alternativa adecuada en el proyecto.
- Revisá el diff final: eliminá imports sin uso, código temporal, logs de depuración y archivos generados que no deban versionarse.
- No incluyas secretos, credenciales ni contenido de archivos `.env` en commits, documentación o respuestas.
- Antes de entregar, comprobá que los cambios no rompan otros roles, consumidores de la API o flujos relacionados.

## Consistencia de operaciones y contratos

- Considerá concurrencia y solicitudes repetidas cuando una operación tenga límites, cambie estados o cree relaciones únicas. Una validación previa aislada puede no ser suficiente.
- Si una operación debe actualizar datos e historial de manera conjunta, asegurá su consistencia mediante una transacción cuando corresponda.
- Al modificar una respuesta de API, revisá todos sus consumidores y las pruebas relacionadas. Documentá cualquier cambio incompatible.
- Las pruebas deben usar datos controlados y un entorno de prueba identificado. No utilices datos reales de Producción ni ejecutes operaciones destructivas sobre una base compartida para verificar código.

## Convención oficial de nomenclatura

Para garantizar coherencia y evitar fragmentación idiomática entre backend y frontend, se establece la siguiente convención obligatoria:

1. **Conceptos de negocio en español obligatorio:**
   - Todas las entidades del dominio deben nombrarse en español: `Reclamo`, `Institucion`, `Ciudadano`, `Usuario`, `Categoria`, `Comunicado`, `Solicitud`, `Ciudad`, `Notificacion`, `Comentario`.
   - **Prohibición:** No introduzcas variantes nuevas en inglés como `Claim`, `Institution`, `Citizen` o `Category` cuando te refieras a conceptos del dominio propio de ReportARG.
2. **Patrones técnicos en inglés permitidos:**
   - Se conservan en inglés los términos técnicos habituales de la industria y frameworks: `Service`, `Controller`, `Model`, `Routes`, `Middleware`, `Token`, `Auth`, `Provider`, `Config`, `Error`.
3. **Estructura de módulos y archivos:**
   - Carpetas de dominio en español: `src/modules/reclamos/`, `src/modules/instituciones/`, `src/modules/usuarios/`, `src/modules/categorias/`, `src/modules/comunicados/`, `src/modules/comentarios/`, `src/modules/notificaciones/`, `src/modules/admin/`, `src/modules/feed/`, `src/modules/informes/`.
   - Modelos: `[entidad]Model.js` (ej. `reclamoModel.js`, `institucionModel.js`, `categoriaModel.js`, `usuarioModel.js`, `notificacionModel.js`).
   - Controladores: `[entidad]Controller.js` o `[ambito][Entidad]Controller.js` (ej. `reclamoController.js`, `adminReclamoController.js`, `institucionController.js`, `categoriaController.js`, `adminUsuarioController.js`).
   - Servicios: `[entidad]Service.js` (ej. `reclamoWorkflowService.js`, `reclamoFilterService.js`, `reclamoTrackingService.js`, `asignacionService.js`, `ciudadService.js`, `notificacionService.js`).
   - Rutas: `[entidad]Routes.js` o `[ambito][Entidad]Routes.js` (ej. `reclamoRoutes.js`, `adminReclamoRoutes.js`, `institucionRoutes.js`, `categoriaRoutes.js`, `adminUsuarioRoutes.js`, `src/modules/admin/ciudadRoutes.js`).
4. **Contratos externos y compatibilidad:**
   - **Prohibición estricta:** No modifiques contratos externos (endpoints HTTP, parámetros de query o body, claves de respuestas JSON, nombres de tablas ni columnas SQL) únicamente por motivos de nomenclatura interna.
   - Respeta siempre los nombres existentes de endpoints (`/api/admin/usuarios`, `/api/admin/instituciones`, etc.) y las tablas de base de datos (`usuarios`, `reclamos`, `instituciones`, `tipo_usuario`, etc.).
   - Los roles canónicos son `'admin'`, `'ciudadano'`, `'institucion'`. Conservá intacto `ROLE_ALIASES` en `src/constants/roles.js` (incluyendo `'usuario'`) para preservar la compatibilidad con los datos reales existentes en la base de datos hasta que se apruebe formalmente una migración de datos.
5. **Mantenimiento y trazabilidad:**
   - Reutilizá los componentes, modelos, servicios y utilidades existentes antes de crear otros nuevos.
   - Al renombrar archivos o métodos, es obligatorio actualizar en el mismo paso todos los `require`, imports, exports, tests unitarios y referencias en la documentación para evitar archivos huérfanos o fallos en ejecución.