# Auditoría Técnica y de Seguridad — Sprint 2: ABM de Soporte (Categorías) (ReportARG)

> [!NOTE]
> **Alcance de la revisión:** Auditoría técnica, de seguridad y de trazabilidad académica (PP1, PP2 y PP3) en modo de solo lectura sobre el código fuente real de `reportarg-api` y `report-arg`, los esquemas y migraciones SQL (`schema_completo_inicial.sql`, `bdreportarg.sql` y `reportarg-api/migrations/*`) y la documentación oficial de [sprint-2-abm-soporte-categorias.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-2-abm-soporte-categorias.md), [sprint-3-ajustes-seguridad-testing.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md) y [admin-reglas-de-negocio.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/admin-reglas-de-negocio.md).

---

## Resumen Ejecutivo de Trazabilidad

| HU | Título | Estado Real | Observación Principal |
| :--- | :--- | :--- | :--- |
| **HU-01** | Crear categoría | **Con discrepancias** | Alta funcional (`201`) con nombre único (`409`), pero **el código es autogenerado** (`CAT-001`…) y se ignora `codigo` del body (no cubre el escenario US-01 `CAT-RED`); faltan validaciones de `estado`, `orden` y longitudes (`300` en UI vs `VARCHAR(255)` en BD). |
| **HU-02** | Modificar categoría | **Con discrepancias** | Edición completa y nombre único (`409`); `codigo` aparece `disabled` en UI, pero **`PUT /api/admin/categorias/:id` ignora cambios en `codigo` sin rechazar con `400`** y repite desajuste de longitudes/orden. |
| **HU-03** | Baja lógica de categoría | **Implementado completo** | Baja lógica (`PATCH /baja`), reactivación (`PATCH /reactivar`), confirmación modal (`ConfirmModal`), historial preservado vía `LEFT JOIN` y bloqueo `409` en borrado físico (`DELETE`) cuando hay dependencias. |
| **HU-04** | Listar categorías | **Implementado completo** | Tabla administrativa con código, nombre, icono, descripción, tipo/ámbito, orden y diferenciación visual de estado (`Activa` / `Inactiva`) ordenada por `orden ASC, nombre ASC`. |
| **HU-05** | Filtrar categorías | **Implementado completo** *(con bug menor)* | Filtros server-side por `tipo`, `estado` y búsqueda con debounce; **bug visual en KPIs**: las tarjetas `Total`/`Activas`/`Inactivas` se recalculan sobre la lista ya filtrada. |
| **HU-06** | Uso en formularios de reclamos | **Parcial / Incompleto** | `GET /api/reclamos/categorias` devuelve categorías activas (`reclamo`/`ambos`), ordenadas, con `descripcion` e `institucion_responsable`, pero **ni `CategoriaDropdown.jsx` ni el formulario de nuevo reclamo muestran la descripción**. |
| **HU-07** | Navegación y filtrado de información | **Implementado completo** *(con detalles menores)* | Filtrado por categoría operativo en Explorar/Feed (`/ciudadano/explorar`, `/institucion/explorar`), Mis Reclamos, Bandeja Institucional, Comunicados y Supervisión Admin; en Explorar el selector no filtra sus opciones al cambiar el tab de tipo. |
| **HU-08** | Clasificación de comunicados | **Con discrepancias** | `POST`/`PUT /api/comunicados` valida existencia y `tipo` (`comunicado`/`ambos`) y guarda en tabla `comunicados`, pero **NO valida `categoria.estado === 'activo'`** (bug crítico de regla de negocio/seguridad). |
| **HU-09** | Orden de visualización | **Implementado completo** *(detalle menor)* | Orden por `orden ASC` respetado en backend y frontend; falta desempate secundario `nombre ASC` en `getParaReclamo()` y `getParaComunicado()`. |
| **HU-10** | Validación de integridad | **Parcial / Incompleto** | Unicidad de `nombre` solo en app (**falta `UNIQUE` y `NOT NULL` en BD**), sin esquemas **Zod** en frontend para categorías, sin validación de longitudes/rangos en backend y sin captura de `ER_DUP_ENTRY`. |
| **HU-11** | Aplicación de reglas de visibilidad | **Parcial / Incompleto** | Endpoints de lectura filtran correctamente `estado = 'activo'` y `tipo`, y `POST /api/reclamos` valida ambas reglas; **falla en escritura de comunicados** (acepta categoría inactiva). |
| **Comp.** | Escenarios de cátedra (US-01 a US-07 / conteo de refs) | **Parcial / Incompleto** | Baja/reactivación y estado vacío cubiertos (con botón erróneo `"Crear primera categoría"` al buscar sin resultados), pero **no existe vista de detalle ni conteo visible de reclamos/comunicados referenciados** ni columna de cobertura en la tabla. |

---

## 1. Trazabilidad de Historias de Usuario y Criterios de Aceptación (Sprint 2)

### HU-01 — Crear categoría
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Backend: [categoriaRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L8), [categoriaController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js#L26-L53), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L75-L91) y [L159-L179](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L159-L179).
  * Frontend: [src/app/admin/categories/crear/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/crear/page.js#L20-L166).
  * Tests: [admin-categories.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/admin/admin-categories.test.js#L79-L142), [admin-regression.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin-regression.test.js#L904-L929).
* **Evaluación de Criterios de Aceptación:**
  * *Creación exitosa:* **Cumple.** Al enviar `nombre`, `descripcion`, `tipo`, `estado` y `orden`, el backend inserta en `categorias` y responde `201 { ok: true, mensaje: 'Categoría creada correctamente', id, codigo }`. El frontend notifica con `toast.success` y redirige a `/admin/categories`.
  * *Nombre único:* **Cumple en aplicación.** `categoriaController.crear` llama a `CategoryModel.nombreExiste(nombre.trim())` y rechaza con `409 Conflict` (`"Ya existe una categoría con ese nombre"`).
  * *Código único y escenario US-01 (`CAT-RED` / `Red`):* **Discrepancia estructural.**
    * El formulario [crear/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/crear/page.js#L25-L31) **no incluye input de `codigo`**.
    * `categoriaController.crear` **no lee ni valida `req.body.codigo`**.
    * `CategoryModel.create()` autogenera siempre el código vía `generarCodigo()` (`CAT-001`, `CAT-002`, …, `ultimoId + 1`).
    * El método `CategoryModel.codigoExiste()` ([categoriaModel.js:170-179](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L170-L179)) está implementado pero **es código muerto** (no se invoca en ningún archivo).
  * *Validación de datos y formatos:* **Parcial.**
    * Backend valida `nombre` no vacío y `tipo` en `['reclamo', 'comunicado', 'ambos']` (`400`).
    * **Faltantes en backend:** No valida `estado` en `crear()` (a diferencia de `editar()`), no valida que `orden` sea entero `>= 0`, ni valida longitud máxima de `nombre` (`VARCHAR(50)`) o `descripcion` (`VARCHAR(255)`).
    * **Desajuste en frontend:** [crear/page.js:107](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/crear/page.js#L107) fija `maxLength={300}` en `descripcion` cuando MySQL solo admite `255`, y `nombre` carece de `maxLength={50}`. Si el admin supera esos límites, MySQL lanza `ER_DATA_TOO_LONG` y la API devuelve `500`.

---

### HU-02 — Modificar categoría
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Backend: [categoriaRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L9), [categoriaController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js#L55-L87), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L93-L100).
  * Frontend: [src/app/admin/categories/editar/[id]/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/editar/%5Bid%5D/page.js#L20-L218).
  * Tests: [admin-categories.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/admin/admin-categories.test.js#L144-L182). *(Sin tests unitarios en frontend para `EditarCategoriaPage`).*
* **Evaluación de Criterios de Aceptación:**
  * *Edición exitosa:* **Cumple.** Carga los datos por `GET /api/admin/categorias/:id`, actualiza `nombre`, `descripcion`, `tipo`, `estado` y `orden` mediante `PUT /api/admin/categorias/:id`, devuelve `404` si no existe y confirma con `toast.success`.
  * *Nombre duplicado:* **Cumple.** Verifica `CategoryModel.nombreExiste(nombre.trim(), id)` excluyendo el propio ID (`409`).
  * *Inmutabilidad de código:* **Parcial / Discrepancia API.** En UI el campo `Código de sistema` está `disabled` ([editar/[id]/page.js:135-141](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/editar/%5Bid%5D/page.js#L135-L141)) y no se envía en el `PUT`. Sin embargo, en backend `categoriaController.editar` **no rechaza con `400`** si se envía un `codigo` distinto en `req.body`: simplemente lo descarta en silencio y responde `200 OK`, apartándose del criterio de cátedra (*"rechaza la edición indicando que el código es inmutable"*).
  * *Validación de datos:* Valida `nombre`, `tipo` y `estado`, pero repite el desajuste `maxLength={300}` vs `VARCHAR(255)` en `descripcion`, ausencia de `maxLength={50}` en `nombre` y ausencia de validación de `orden` en backend.

---

### HU-03 — Baja lógica de categoría
* **Estado real:** `Implementado completo`
* **Archivos involucrados:**
  * Backend: [categoriaRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L10-L12), [categoriaController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js#L89-L137), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L102-L157).
  * Frontend: [CategoriaPanel.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L128-L185), [CategoriaModals.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaModals.jsx#L31-L80).
  * Tests: [admin-categories.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/admin/admin-categories.test.js#L184-L316), [admin-regression.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin-regression.test.js#L430-L469).
* **Evaluación de Criterios de Aceptación:**
  * *Desactivación lógica sin borrado físico:* **Cumple.** `PATCH /api/admin/categorias/:id/baja` ejecuta `UPDATE categorias SET estado = 'inactivo'`, devolviendo `404` si no existe y `409` si ya está inactiva.
  * *Confirmación modal:* **Cumple.** `CategoriaModals.jsx` usa `ConfirmModal` explicando que la categoría deja de estar disponible para nuevos reportes pero preserva intactos reclamos y comunicados históricos.
  * *Reactivación:* **Cumple.** `PATCH /api/admin/categorias/:id/reactivar` vuelve a `estado = 'activo'`, con modal de confirmación y rechazo `409` si ya está activa.
  * *Protección complementaria en borrado físico:* Existe `DELETE /api/admin/categorias/:id`, pero `CategoryModel.delete()` verifica previamente `reclamos`, `comunicados` e `institucion_categorias`; si existe al menos una referencia devuelve `409 Conflict` recomendando usar la baja lógica.
* **Observación menor:** Las bajas/reactivaciones de categorías no registran trazabilidad en `admin_auditoria` ([auditoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/admin/auditoriaModel.js)).

---

### HU-04 — Listar categorías
* **Estado real:** `Implementado completo`
* **Archivos involucrados:**
  * Backend: [categoriaController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js#L6-L14), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L5-L64).
  * Frontend: [src/app/admin/categories/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/page.js), [CategoriaPanel.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L257-L385).
* **Evaluación de Criterios de Aceptación:**
  * *Visualización completa:* **Cumple.** Muestra icono oficial (`getCategoryIcon`), nombre, código (`cat.codigo`), descripción, ámbito/tipo con badges por color (`reclamo` ámbar, `comunicado` celeste, `ambos` esmeralda), columna `Orden` numérica y columna `Estado`.
  * *Diferenciación visual activa vs. inactiva:* **Cumple.** Usa `StatusBadge` (`Activa` / `Inactiva`) y cambia la acción disponible entre botón `Desactivar` (`danger-soft`) y `Activar` (`success`).
  * *Orden aplicado:* **Cumple.** `ORDER BY c.orden ASC, c.nombre ASC` en SQL.

---

### HU-05 — Filtrar categorías
* **Estado real:** `Implementado completo` *(con bug menor en tarjetas KPI)*
* **Archivos involucrados:**
  * Backend: [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L41-L55).
  * Frontend: [CategoriaFilterBar.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaFilterBar.jsx), [CategoriaStatsCards.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaStatsCards.jsx), [CategoriaPanel.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L47-L125).
  * Tests: [admin-modularization.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin-modularization.test.js#L333-L362).
* **Evaluación de Criterios de Aceptación:**
  * *Filtrado por tipo y estado:* **Cumple.** Soporta `tipo` (`reclamo`, `comunicado`, `ambos`), `estado` (`activo`, `inactivo`) y búsqueda textual libre (`busqueda`) por `nombre`, `codigo` o `descripcion` con debounce (350 ms) y protección contra condiciones de carrera (`reqIdRef`).
  * **Bug visual detectado:** En [CategoriaPanel.jsx:123-125](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L123-L125), `totalCategorias`, `activasCount` e `inactivasCount` se derivan del array `categorias` **ya filtrado por el backend**. Al hacer clic en la tarjeta `Activas`, `Inactivas` cae artificialmente a `0` y `Total Categorías` cambia al conteo filtrado.

---

### HU-06 — Uso en formularios de reclamos
* **Estado real:** `Parcial / Incompleto`
* **Archivos involucrados:**
  * Backend: [reclamoRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/routes/reclamoRoutes.js#L8), [reclamoController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/controllers/reclamoController.js#L23-L45), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L181-L189), [reclamoWorkflowService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/services/reclamoWorkflowService.js#L53-L56).
  * Frontend: [useCategorias.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/hooks/useCategorias.js), [src/app/ciudadano/reclamos/nuevo/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/reclamos/nuevo/page.js#L31-L53) y [L475-L498](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/reclamos/nuevo/page.js#L475-L498), [CategoriaDropdown.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/ui/CategoriaDropdown.jsx).
* **Evaluación de Criterios de Aceptación:**
  * *Categorías activas válidas según tipo (`reclamo`/`ambos`) y ordenadas:* **Cumple.** `CategoryModel.getParaReclamo()` filtra `estado = 'activo' AND tipo IN ('reclamo', 'ambos') ORDER BY orden ASC`. El formulario usa `useCategorias("reclamo", true, idCiudad)` (sin caché obsoleta) y `reclamoWorkflowService.crearReclamo` vuelve a validar en backend que la categoría exista, sea `activo` y de tipo `reclamo`/`ambos`. Además informa al ciudadano la institución responsable asignada.
  * *Visualización de la descripción:* **NO CUMPLE en UI.** Aunque el backend devuelve `descripcion` en cada objeto de `/api/reclamos/categorias`, [CategoriaDropdown.jsx:176-186](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/ui/CategoriaDropdown.jsx#L176-L186) renderiza únicamente el icono y `cat.nombre`, y [nuevo/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/reclamos/nuevo/page.js#L475-L498) tampoco muestra `categoriaSeleccionada.descripcion` debajo del selector.
  * *Detalle menor:* `getParaReclamo()` omite la columna `codigo` en el `SELECT`, por lo que `CategoriaDropdown` cae en fallback por `cat.nombre` al resolver el icono de marca.

---

### HU-07 — Navegación y filtrado de información
* **Estado real:** `Implementado completo` *(con observaciones menores)*
* **Archivos involucrados:**
  * Backend: [feedController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedController.js#L7-L65), [feedModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedModel.js#L34-L37) y [L84-L87](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedModel.js#L84-L87), [reclamoFilterService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/services/reclamoFilterService.js#L33-L35), [reclamoModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/models/reclamoModel.js#L86) y [L325-L328](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/models/reclamoModel.js#L325-L328).
  * Frontend: [ExploreView.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/explorar/ExploreView.jsx), [ciudadano/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/page.js#L257-L275), [ciudadano/reclamos/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/reclamos/page.js), [ReclamoFilters.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/reclamos/ReclamoFilters.jsx), [institucion/reclamos/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/reclamos/page.js), [InstitucionReclamoFilterBar.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/reclamos/InstitucionReclamoFilterBar.jsx), [institucion/comunicados/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/page.js#L180-L182), [admin/reclamos/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/reclamos/page.js).
* **Evaluación de Criterios de Aceptación:**
  * *Filtrado por categoría en reclamos y comunicados:* **Cumple.** Funciona de punta a punta en Explorar (`/ciudadano/explorar` y `/institucion/explorar`, incluyendo deep-linking `?categoria=ID` desde "Temas más reportados"), Mis Reclamos, Bandeja Institucional, Comunicados Institucionales y Supervisión Admin.
  * *Visualización organizada:* **Cumple.** Todas las cards ([ReclamoFeedCard.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/feed/ReclamoFeedCard.jsx#L168-L173), [ComunicadoFeedCard.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/feed/ComunicadoFeedCard.jsx#L67-L72)) muestran badge con icono y nombre de categoría, chips de filtros activos y botón `"Limpiar filtros"`.
* **Observaciones menores:**
  * En [ExploreView.jsx:28,171-180](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/explorar/ExploreView.jsx#L171-L180), al elegir el tab `Reclamos` o `Comunicados`, el selector de categoría no restringe las opciones al tipo elegido (sigue mostrando todas las activas de `/feed/categorias`).
  * El mapa comunitario ([CiudadMapaView.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/mapa/CiudadMapaView.jsx)) permite filtrar por estado pero no por categoría.
  * `feedController.getFeed` no valida formato numérico de `req.query.categoria` (a diferencia de `reclamoFilterService`).

---

### HU-08 — Clasificación de comunicados
* **Estado real:** `Con discrepancias` *(bug crítico de validación en backend)*
* **Archivos involucrados:**
  * Backend: [comunicadoRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoRoutes.js), [comunicadoController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L20-L71) y [L106-L148](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L106-L148), [comunicadoModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoModel.js), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L191-L199).
  * Frontend: [src/app/institucion/comunicados/nuevo/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/nuevo/page.js), [src/app/institucion/comunicados/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/page.js#L374-L387).
  * Tests: [comunicado.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/comunicados/comunicado.test.js).
* **Evaluación de Criterios de Aceptación:**
  * *Selección de categoría y guardado asociado:* **Cumple.** `GET /api/comunicados/categorias` trae categorías activas de tipo `comunicado` / `ambos`, la institución selecciona una en grilla de tarjetas (alta) o `CategoriaDropdown` (edición) y se persiste en `comunicados.id_categoria`.
  * *Validación de tipo en backend:* **Cumple.** `comunicadoController.crear` y `editar` verifican `[CATEGORY_TYPES.COMUNICADO, CATEGORY_TYPES.AMBOS].includes(categoria.tipo)` (`400` si es solo `reclamo`).
  * **BUG CRÍTICO (visibilidad/estado):** En [comunicadoController.js:50-57](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L50-L57) y [L124-L131](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L124-L131) **NO se valida `categoria.estado === 'activo'`**. A diferencia de reclamos, un request directo a `POST /api/comunicados` o `PUT /api/comunicados/:id` con el ID de una categoría dada de baja lógica se acepta y guarda correctamente.
  * **Bugs menores en UI (`institucion/comunicados/nuevo/page.js`):**
    * El `catch` ([L119-120](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/nuevo/page.js#L119-L120)) ignora `err.response?.data?.mensaje` y siempre muestra `"Error de conexión. Intentá de nuevo."`.
    * Si hubiera 0 categorías activas de comunicado, la condición `categorias.length === 0` ([L206-207](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/nuevo/page.js#L206-L207)) muestra permanentemente `"Cargando categorías…"` en lugar de distinguir `loadingCats` de lista vacía.
    * Usa `useCategorias("comunicado")` con caché en memoria (`forceRefresh = false`), pudiendo mostrar una categoría recién desactivada hasta recargar la pestaña.

---

### HU-09 — Orden de visualización
* **Estado real:** `Implementado completo` *(con detalle menor de desempate)*
* **Archivos involucrados:**
  * Backend: [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L57), [L186](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L186), [L196](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L196).
  * Frontend: [CategoriaPanel.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx), [CategoriaDropdown.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/ui/CategoriaDropdown.jsx), [institucion/comunicados/nuevo/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/nuevo/page.js).
* **Evaluación:** El backend ordena por `orden ASC` y el frontend preserva exactamente el orden recibido.
* **Detalles menores:** `getParaReclamo()` y `getParaComunicado()` no incluyen desempate `nombre ASC` para categorías con igual `orden` (ej. varias con `orden = 0`). Además, [InstitutionModel.getCategoriasByInstitucion](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionModel.js#L158) ordena por `c.nombre ASC` en vez de `c.orden ASC`.

---

### HU-10 — Validación de integridad
* **Estado real:** `Parcial / Incompleto`
* **Archivos involucrados:**
  * Frontend: [schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js), [crear/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/crear/page.js), [editar/[id]/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/editar/%5Bid%5D/page.js).
  * Backend: [categoriaController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js), [categoriaModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js).
  * BD: [schema_completo_inicial.sql](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L110-L120).
* **Evaluación de Criterios de Aceptación:**
  * *Código único:* Garantizado en BD (`UNIQUE KEY codigo`) y autogenerado por el sistema, pero sin manejo explícito de `ER_DUP_ENTRY` en caso de colisión concurrente o código `CAT-XXX` preexistente.
  * *Nombre único:* Validado en aplicación (`409`), pero **sin constraint `UNIQUE` ni `NOT NULL` en MySQL** (vulnerable a condiciones de carrera TOCTOU o escrituras directas en BD).
  * *Formato válido (Frontend Zod + Backend):* **Incompleto.** No existe ningún schema Zod de categorías en [schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js); las validaciones en UI son manuales y no coinciden con las longitudes SQL (`maxLength={300}` vs `VARCHAR(255)`, `nombre` sin límite vs `VARCHAR(50)`). En backend no se validan longitudes, `orden` entero `>= 0` ni `estado` válido en `POST`.

---

### HU-11 — Aplicación de reglas de visibilidad
* **Estado real:** `Parcial / Incompleto`
* **Evaluación:**
  * *Lectura en formularios:* **Cumple.** `/api/reclamos/categorias` (`activo` + `reclamo`/`ambos`), `/api/comunicados/categorias` (`activo` + `comunicado`/`ambos`) y `/api/feed/categorias` (`activo`).
  * *Regla en escritura (defensa en profundidad en backend):* **Cumple en reclamos** ([reclamoWorkflowService.js:54](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/services/reclamoWorkflowService.js#L54)), **incumple en comunicados** ([comunicadoController.js:50-57,124-131](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L50-L57)) al no comprobar `categoria.estado === 'activo'`.

---

### Funcionalidades Complementarias del Material de Cátedra (Sección 4 del Sprint 2)
* **Edición con código inmutable:** Bloqueada en UI (`disabled`), ignorada sin error en API (`PUT` no rechaza si llega `codigo` alterado).
* **Baja lógica y reactivación con modal:** **Implementado completo** (`CategoriaModals.jsx` + `PATCH /baja` + `PATCH /reactivar`).
* **Estado sin resultados (ej. búsqueda `"XYZ"`):** **Implementado con defecto menor de UX.** [CategoriaPanel.jsx:234-255](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L234-L255) muestra `"No se encontraron categorías"` y `"No hay resultados para los criterios seleccionados."`, pero renderiza igualmente el botón `"Crear primera categoría"` incluso cuando hay categorías cargadas y solo falló la búsqueda.
* **Detalle y conteo de referencias (reclamos/comunicados):** **No encontrado.** No existe pantalla/modal de detalle con conteo de reclamos o comunicados referenciados por categoría, ni `getAll()`/`getById()` devuelven esos totales. El conteo solo aparece como mensaje de rechazo `409` al intentar un `DELETE` físico. Asimismo, `getAll()` calcula `instituciones_especializadas_count` y `ciudades_especializadas_count`, pero **tampoco se muestran en la tabla** de `CategoriaPanel.jsx` (a diferencia de lo indicado en [admin-reglas-de-negocio.md:422-423](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/admin-reglas-de-negocio.md#L422-L423)); en su lugar se implementó el botón `Asignación` ([CategoriaAsignacionModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaAsignacionModal.jsx)).

---

## 2. Coherencia con Base de Datos y Relaciones

### Estructura real de la tabla `categorias`
Extraída de [schema_completo_inicial.sql](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L110-L120) y [bdreportarg.sql](file:///c:/Users/usuario/Desktop/reportARG/bdreportarg.sql#L62-L72):

```sql
CREATE TABLE `categorias` (
  `id_categoria` int NOT NULL AUTO_INCREMENT,
  `nombre` varchar(50) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `descripcion` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `codigo` varchar(20) COLLATE utf8mb4_general_ci NOT NULL,
  `estado` enum('activo','inactivo') COLLATE utf8mb4_general_ci DEFAULT 'activo',
  `orden` int DEFAULT '0',
  `tipo` enum('reclamo','comunicado','ambos') COLLATE utf8mb4_general_ci NOT NULL,
  PRIMARY KEY (`id_categoria`),
  UNIQUE KEY `codigo` (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
```

### Análisis de coherencia e integridad referencial
1. **Restricciones `UNIQUE` y nulabilidad:**
   * `codigo`: `NOT NULL` + `UNIQUE KEY codigo (codigo)` → **Correcto**.
   * `nombre`: `VARCHAR(50) DEFAULT NULL` **sin índice `UNIQUE`** → **Brecha de integridad** respecto a HU-10.
   * `estado` (`ENUM('activo','inactivo')`) y `orden` (`INT DEFAULT 0`) → **Coherentes** con el dominio de baja lógica y prioridad.
2. **Claves Foráneas y comportamiento ante borrado:**
   * **`reclamos.id_categoria`** ([schema_completo_inicial.sql:163](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L163)): `CONSTRAINT reclamos_ibfk_2 FOREIGN KEY (id_categoria) REFERENCES categorias (id_categoria)` (`ON DELETE RESTRICT` por defecto). Protege a nivel de motor contra borrados físicos con reclamos existentes.
   * **`comunicados.id_categoria`** ([schema_completo_inicial.sql:267](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L267)): `CONSTRAINT fk_comunicados_categoria FOREIGN KEY (id_categoria) REFERENCES categorias (id_categoria)` (`ON DELETE RESTRICT`).
     * *Nota evolutiva:* Aunque [sprint-3-ajustes-seguridad-testing.md:66](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md#L66) aún registra como deuda que los comunicados compartían la tabla `reclamos`, **en el estado actual ya existe la tabla independiente `comunicados`** utilizada por `ComunicadoModel`, `FeedModel` y `CategoryModel.delete`.
   * **`institucion_categorias.id_categoria`** ([001_sprint4_schema_reclamos.sql:28](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/001_sprint4_schema_reclamos.sql#L28)): `FOREIGN KEY (id_categoria) REFERENCES categorias (id_categoria) ON DELETE CASCADE`. Aun siendo `CASCADE` en MySQL, `CategoryModel.delete()` detiene la operación con `409` si existen asignaciones institucionales.
3. **Catálogo inicial (Seed):**
   * [003_seed_catalogo_categorias.sql](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/003_seed_catalogo_categorias.sql) carga exactamente las **11 categorías** documentadas en Sprint 2 (`LUZ`, `AGUA`, `SEG`, `TRANS`, `RES`, `OBR`, `ALUM`, `ESP`, `ALERT`, `INFO`, `SALUD`) con sus tipos y órdenes (1 a 11).
   * **Anomalía del seed:** Las líneas [26-29](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/003_seed_catalogo_categorias.sql#L26-L29) realizan un `CROSS JOIN` entre `instituciones` y `categorias`, insertando en `institucion_categorias` incluso categorías de tipo `comunicado` (`ALERT`, `INFO`, `SALUD`) para todas las instituciones, en tensión con la regla posterior `ciudad + categoría -> 1 sola institución`.
4. **Historial tras baja lógica:**
   * Todas las consultas de lectura histórica (`ClaimModel.getByUsuario`, `getPublicosPorCiudad`, `getById`, `getBandejaInstitucion`, `getLista`, `getParaMapa`, `getPorCategoria`; `ComunicadoModel.getByInstitucion`; `FeedModel.getFeed`; `informeModel.getCohorteInstitucion`) hacen `LEFT JOIN categorias c ON c.id_categoria = ...` sin filtrar por `c.estado = 'activo'`. Los reclamos, comunicados e informes pasados **mantienen visible su categoría histórica**.
   * [FeedModel.getTendencias](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedModel.js#L159) filtra `WHERE estado = 'activo'`, evitando que categorías dadas de baja sigan figurando en tendencias.
5. **Reproducibilidad del esquema:**
   * Tal como advierte [REGLAS_MIGRACIONES.md:26](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/REGLAS_MIGRACIONES.md#L26), `reportarg-api/migrations/` no contiene un script inicial `000` con `CREATE TABLE categorias / reclamos / comunicados`; ese DDL base reside en `schema_completo_inicial.sql` en la raíz.

---

## 3. Seguridad, Permisos y Ajustes Heredados de Sprint 3 en Categorías

### Mapa completo de endpoints de categorías

| Endpoint | Montaje y Ruta | Middlewares | Acceso y comportamiento |
| :--- | :--- | :--- | :--- |
| `GET /api/admin/categorias` | [app.js:43,49](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L43-L49) + [categoriaRoutes.js:5](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L5) | `verifyToken`, `requireAdmin` | Solo `admin` (`401` / `403`). Lista activas e inactivas + filtros. |
| `GET /api/admin/categorias/:id` | [categoriaRoutes.js:7](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L7) | `verifyToken`, `requireAdmin` | Solo `admin`. Obtiene categoría por ID. |
| `GET /api/admin/categorias/:id/asignacion` | [categoriaRoutes.js:6](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L6) | `verifyToken`, `requireAdmin` | Solo `admin`. Resuelve institución especializada o principal por ciudad. |
| `POST /api/admin/categorias` | [categoriaRoutes.js:8](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L8) | `verifyToken`, `requireAdmin` | Solo `admin`. Alta (`201`). |
| `PUT /api/admin/categorias/:id` | [categoriaRoutes.js:9](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L9) | `verifyToken`, `requireAdmin` | Solo `admin`. Edición (`200`). |
| `PATCH /api/admin/categorias/:id/baja` | [categoriaRoutes.js:10](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L10) | `verifyToken`, `requireAdmin` | Solo `admin`. Baja lógica (`200` / `409`). |
| `PATCH /api/admin/categorias/:id/reactivar` | [categoriaRoutes.js:11](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L11) | `verifyToken`, `requireAdmin` | Solo `admin`. Reactivación (`200` / `409`). |
| `DELETE /api/admin/categorias/:id` | [categoriaRoutes.js:12](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaRoutes.js#L12) | `verifyToken`, `requireAdmin` | Solo `admin`. Borrado físico solo sin referencias (`200` / `409`). |
| `GET /api/admin/reclamos/por-categoria` | [adminReclamoRoutes.js:14](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/routes/adminReclamoRoutes.js#L14) | `verifyToken`, `requireAdmin` | Solo `admin`. Estadística de reclamos por categoría. |
| `GET /api/feed/categorias` | [app.js:64](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L64) + [feedRoutes.js:7](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedRoutes.js#L7) | Público | Público. Solo categorías `activo`. |
| `GET /api/reclamos/categorias` | [app.js:68](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L68) + [reclamoRoutes.js:8](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/routes/reclamoRoutes.js#L8) | `optionalToken` | Público / opcional auth. Solo `activo` + `reclamo`/`ambos` + institución responsable. |
| `GET /api/comunicados/categorias` | [app.js:71](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L71) + [comunicadoRoutes.js:6](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoRoutes.js#L6) | Público | Público. Solo `activo` + `comunicado`/`ambos`. |

### Evaluación de controles de seguridad y Sprint 3
1. **Protección de endpoints de administración (`401`/`403`):**
   * **Sólida.** [app.js:43](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L43) aplica `app.use('/api/admin', verifyToken, requireAdmin)` globalmente antes de montar `/api/admin/categorias`.
   * [authMiddleware.js:15-56](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/middlewares/authMiddleware.js#L15-L56) valida contra MySQL en cada petición: exige `activo = 1` (revocación inmediata, superando la deuda de los 15 minutos del JWT mencionada en Sprint 3) y toma el rol real desde BD en vez de confiar en el claim `role` del JWT.
   * Sin token / inválido / usuario inactivo → `401`. Rol distinto de `admin` → `403 { codigo: 'ROL_NO_AUTORIZADO', rolActual }`.
   * En frontend, [middleware.js:28-30](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/middleware.js#L28-L30) protege `/admin/:path*` y [apiClient.js:51-121](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/apiClient.js#L51-L121) inyecta el Bearer token y redirige ante `401` o `403 ROL_NO_AUTORIZADO`.
2. **Prevención de filtración de categorías inactivas y metadatos:**
   * Los 3 endpoints de lectura pública (`/feed/categorias`, `/reclamos/categorias`, `/comunicados/categorias`) **no filtran categorías inactivas**.
   * **Brecha en escritura:** `POST /api/comunicados` y `PUT /api/comunicados/:id` aceptan un `id_categoria` inactivo si el cliente omite el frontend.
   * **Exposición de metadatos internos en `/api/feed/categorias`:** [feedController.js:57-65](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedController.js#L57-L65) llama a `CategoryModel.getAll()` sin pasar `{ estado: 'activo' }` y filtra en JavaScript, exponiendo `instituciones_especializadas_count` y `ciudades_especializadas_count` en un endpoint público y ejecutando subconsultas extra innecesarias.
   * **Fallback territorial en `/api/reclamos/categorias`:** [reclamoController.js:26](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/controllers/reclamoController.js#L26) usa `req.query.id_ciudad || req.user?.id_ciudad || 1` sin validar tipo numérico y con fallback hardcodeado a `1` (Viale).
3. **Consistencia de errores:**
   * Persiste la convivencia de `{ error, codigo }` (en `authMiddleware.js`) frente a `{ ok: false, mensaje }` (en `categoriaController.js` y `errorHandler.js`), deuda ya identificada en Sprint 3.
   * Los errores SQL (`ER_DUP_ENTRY`, `ER_DATA_TOO_LONG`) no se traducen a `400`/`409` en `categoriaController.js`, devolviendo `500` genérico.
4. **Testing y Swagger (SCRUM-172 y SCRUM-174):**
   * **Tests existentes:**
     * Backend: [admin-categories.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/admin/admin-categories.test.js) (16 casos con Jest + Supertest mockeando `db.query`) y [comunicado.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/comunicados/comunicado.test.js).
     * Frontend: [admin.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin.test.js), [admin-regression.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin-regression.test.js#L424-L470), [admin-modularization.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/admin-modularization.test.js#L333-L362), [security.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/security.test.js).
   * **Tests ausentes:** Faltan pruebas para `GET /api/feed/categorias`, `GET /api/reclamos/categorias`, `GET /api/comunicados/categorias`, filtros `busqueda`/`tipo`/`estado`, ordenamiento, rechazo de categoría inactiva en comunicados, edición en `EditarCategoriaPage`, `CategoriaDropdown` y `useCategorias`.
   * **Swagger (`/api/docs`) incompleto:** [swagger-output.json](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/docs/swagger-output.json) **no incluye `/api/admin/categorias/*`, `/api/feed/categorias` ni `/api/comunicados/categorias`** (solo contiene `/api/reclamos/categorias` y `/api/admin/reclamos/por-categoria`), porque `swagger-autogen` no resuelve importaciones desestructuradas desde `index.js` en [app.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L48-L49).

---

## 4. Hallazgos, Bugs y Riesgos para la Defensa del Final de PP3

### Fortalezas clave para destacar en la defensa
1. **Entidad de soporte verdaderamente transversal:** Categorías no es un CRUD aislado; articula Reclamos, Comunicados, Explorar/Feed, Informes y Asignación Territorial (`ciudad + categoría -> institución`).
2. **Integridad histórica en dos niveles:** Baja lógica con reactivación y confirmación modal + bloqueo `409` en `CategoryModel.delete()` + `FOREIGN KEY ... ON DELETE RESTRICT` en `reclamos` y `comunicados` + `LEFT JOIN` en todas las vistas históricas.
3. **Seguridad robusta en backend y frontend:** Protección global de `/api/admin/*` con `verifyToken` + `requireAdmin`, validación contra BD en cada request (revocación inmediata y rol canónico desde BD), `middleware.js` en Next.js e interceptor centralizado `apiClient.js`.
4. **Alineación exacta del catálogo inicial:** Las 11 categorías del documento de Sprint 2 coinciden 1 a 1 con `003_seed_catalogo_categorias.sql`.

### Bugs y hallazgos priorizados a corregir

| Prioridad | Bug / Riesgo | Archivo y líneas | Acción recomendada |
| :--- | :--- | :--- | :--- |
| **Alta** | `comunicadoController.crear` y `editar` no validan `categoria.estado === 'activo'` | [comunicadoController.js:50-57,124-131](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/comunicados/comunicadoController.js#L50-L57) | Agregar chequeo `if (categoria.estado !== 'activo') return res.status(400)...` y test en `comunicado.test.js`. |
| **Alta** | Desajuste de longitudes (`maxLength={300}` vs `VARCHAR(255)`, `nombre` sin límite vs `VARCHAR(50)`) y falta de validación de `estado` (en `POST`), `orden` entero `>= 0` y longitudes en backend | [crear/page.js:93-128](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/crear/page.js#L93-L128), [editar/[id]/page.js:143-180](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/categories/editar/%5Bid%5D/page.js#L143-L180), [categoriaController.js:26-87](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaController.js#L26-L87) | Crear schema Zod en `schemas.js` alineado a MySQL (`nombre <= 50`, `descripcion <= 255`, `orden >= 0` entero) y replicar validaciones en backend con `400`. |
| **Alta (Seguridad)** | Dumps SQL en la raíz del workspace contienen emails reales, hashes bcrypt y refresh tokens JWT históricos | [bdreportarg.sql:498](file:///c:/Users/usuario/Desktop/reportARG/bdreportarg.sql#L498), [schema_completo_inicial.sql:356-373](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L356-L373) | Sanitizar/anonimizar datos o retirar dumps con tokens/usuarios reales antes de entregar o publicar el repositorio. |
| **Media** | `CategoriaDropdown.jsx` y `ciudadano/reclamos/nuevo/page.js` no muestran `cat.descripcion` (criterio explícito HU-06) | [CategoriaDropdown.jsx:176-186](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/ui/CategoriaDropdown.jsx#L176-L186), [nuevo/page.js:475-498](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/ciudadano/reclamos/nuevo/page.js#L475-L498) | Renderizar `cat.descripcion` como texto auxiliar en el selector o bajo el campo al seleccionar una categoría. |
| **Media** | Falta `UNIQUE` y `NOT NULL` en `categorias.nombre` en BD; `generarCodigo()` sin control de colisión / `ER_DUP_ENTRY` | [schema_completo_inicial.sql:112](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql#L112), [categoriaModel.js:75-82](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L75-L82) | Agregar migración con `MODIFY nombre VARCHAR(50) NOT NULL` + `ADD UNIQUE KEY uq_categorias_nombre (nombre)` y mapear `ER_DUP_ENTRY` a `409`. |
| **Media** | KPIs de `CategoriaPanel` recalculados sobre la lista filtrada y botón `"Crear primera categoría"` en búsquedas sin resultados | [CategoriaPanel.jsx:123-125,245-253](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/categorias/CategoriaPanel.jsx#L123-L125) | Calcular KPIs globales (o desde endpoint `/stats`) y en estado vacío con filtros mostrar `"Limpiar filtros"` en vez de `"Crear primera categoría"`. |
| **Media** | `NuevoComunicadoPage` oculta mensajes de error del backend en `catch` y muestra `"Cargando categorías…"` si hay 0 categorías | [institucion/comunicados/nuevo/page.js:119-120,206-207](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/comunicados/nuevo/page.js#L119-L120) | Mostrar `err.response?.data?.mensaje` y diferenciar `loadingCats` de `categorias.length === 0`. |
| **Media** | Swagger (`/api/docs`) no documenta `/api/admin/categorias/*`, `/api/feed/categorias` ni `/api/comunicados/categorias` | [swagger-output.json](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/docs/swagger-output.json), [generate.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/docs/generate.js) | Ajustar `endpointsFiles` en `generate.js` o las importaciones en `app.js` y regenerar `swagger-output.json`. |
| **Baja** | `/api/feed/categorias` filtra en JS y expone conteos admin; `/api/reclamos/categorias` usa fallback `|| 1`, omite `codigo` y no tiene desempate `nombre ASC` | [feedController.js:57-65](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/feed/feedController.js#L57-L65), [reclamoController.js:26](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/reclamos/controllers/reclamoController.js#L26), [categoriaModel.js:181-199](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/categorias/categoriaModel.js#L181-L199) | Filtrar en SQL con proyección acotada, sumar `codigo` y `ORDER BY orden ASC, nombre ASC`, y eliminar fallback hardcodeado a `1`. |

### Discrepancias entre Documentación y Código (puntos críticos ante preguntas del tribunal)
1. **Código manual (`CAT-RED`) vs. código autogenerado (`CAT-001`) e inmutabilidad en `PUT`:** Definir si se incorpora rechazo `400` cuando se intenta cambiar `codigo` en `PUT` (y/o campo código opcional al crear) o si se documenta formalmente la decisión de autogeneración inmutable por sistema (y se elimina el método muerto `codigoExiste()`).
2. **Validación con Zod en Categorías:** No mencionar Zod como implementado en categorías salvo que se agregue primero a [schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js).
3. **Conteo de referencias y columna "Cobertura Institucional":** Ni el conteo de reclamos/comunicados asociados (Sección 4 de Sprint 2) ni la columna "Cobertura Institucional" ([admin-reglas-de-negocio.md:423](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/admin-reglas-de-negocio.md#L423)) figuran actualmente en la tabla de `CategoriaPanel.jsx`.
4. **Deudas de Sprint 3 ya resueltas en el código pero aún vigentes en el documento:**
   * Los comunicados **ya tienen su propia tabla `comunicados`** (no comparten `reclamos`).
   * La inhabilitación de un usuario (`activo = 0`) **revoca el acceso inmediatamente** en `authMiddleware.js` (no espera los 15 minutos del JWT).
   Conviene actualizar [sprint-3-ajustes-seguridad-testing.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md#L65-L66) o aclararlo expresamente durante la exposición.

