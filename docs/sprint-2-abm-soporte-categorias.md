# Sprint 2: ABM de Soporte (Categorías)

## 1. Entidad de Soporte y Catálogo Inicial
* **Entidad elegida:** **Categorías** (rol transversal para clasificar **Reclamos** y **Comunicados**).
* **Atributos clave:** `código`, `nombre`, `descripción`, `tipo` (`reclamo`, `comunicado`, `ambos`), `orden` y `estado` (activo / inactivo con baja lógica).

### Catálogo inicial de Categorías
| Código | Nombre | Descripción | Tipo | Orden |
| :--- | :--- | :--- | :--- | :--- |
| `LUZ` | Cortes de luz | Problemas de suministro eléctrico, cortes o fallas en el servicio | `ambos` | 3 |
| `AGUA` | Problemas de agua | Falta de agua, baja presión o problemas de calidad | `ambos` | 4 |
| `SEG` | Seguridad | Robos, vandalismo o situaciones que representen riesgo | `ambos` | 1 |
| `TRANS` | Transporte público | Problemas en colectivos, paradas o frecuencia del servicio | `ambos` | 5 |
| `RES` | Residuos | Recolección de basura, acumulación o limpieza urbana | `reclamo` | 7 |
| `OBR` | Obras viales | Calles en mal estado, veredas rotas o trabajos inconclusos | `reclamo` | 8 |
| `ALUM` | Alumbrado público | Luminarias apagadas, rotas o con mal funcionamiento | `reclamo` | 6 |
| `ESP` | Espacios públicos | Problemas en plazas, parques o espacios comunitarios | `reclamo` | 9 |
| `ALERT` | Alertas | Avisos importantes como cortes programados o emergencias | `comunicado` | 2 |
| `INFO` | Información general | Comunicaciones informativas de interés general | `comunicado` | 11 |
| `SALUD` | Salud | Campañas de vacunación u otras iniciativas sanitarias | `comunicado` | 10 |

## 2. Sprint Backlog (HU-01 a HU-11)

| Nro | Historia de Usuario | Prioridad | SP | Horas | Dependencias |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **HU-01** | **Crear categoría:** Como administrador, quiero crear nuevas categorías con código, nombre, descripción, tipo, estado y orden, para poder clasificar correctamente los reclamos y comunicados. | Alta | 5 | ~14 hs | Ninguna |
| **HU-02** | **Modificar categoría:** Como administrador, quiero editar los datos de una categoría (nombre, descripción, tipo, estado y orden), para mantener la información actualizada sin perder consistencia. | Alta | 5 | ~12 hs | HU-01 |
| **HU-03** | **Baja lógica de categoría:** Como administrador, quiero desactivar una categoría, para que deje de estar disponible sin eliminarla físicamente del sistema. | Alta | 3 | ~10 hs | HU-01 |
| **HU-04** | **Listar categorías:** Como administrador, quiero visualizar un listado de categorías con su código, tipo, estado y orden, para gestionarlas de forma clara y organizada. | Alta | 3 | ~10 hs | HU-01 |
| **HU-05** | **Filtrar categorías:** Como administrador, quiero filtrar categorías por tipo y estado, para encontrar rápidamente la información que necesito. | Media | 2 | ~6 hs | HU-04 |
| **HU-06** | **Uso en formularios de reclamos:** Como ciudadano, quiero ver las categorías activas correspondientes a reclamos, ordenadas por prioridad y con su descripción, para seleccionar correctamente el problema que estoy reportando. | Alta | 5 | ~14 hs | HU-01 |
| **HU-07** | **Navegación y filtrado de información:** Como ciudadano, quiero poder visualizar reclamos y comunicados organizados por categoría, para encontrar rápidamente la información relevante según mi interés. | Media | 3 | ~10 hs | HU-04 |
| **HU-08** | **Clasificación de comunicados:** Como institución, quiero seleccionar una categoría al crear un comunicado, para organizar la información que publico y facilitar su búsqueda por parte de los ciudadanos. | Alta | 5 | ~14 hs | HU-01 |
| **HU-09** | **Orden de visualización:** Como usuario, quiero que las categorías se muestren ordenadas según su prioridad, para acceder más fácilmente a las más relevantes. | Media | 2 | ~6 hs | HU-04 |
| **HU-10** | **Validación de integridad:** Como sistema, quiero validar que las categorías sean únicas y consistentes, para evitar duplicaciones y mantener la integridad de los datos. | Alta | 5 | ~10 hs | HU-01 |
| **HU-11** | **Aplicación de reglas de visibilidad:** Como sistema, quiero mostrar únicamente las categorías activas y correspondientes al tipo de entidad (reclamo o comunicado), para garantizar una experiencia coherente al usuario. | Alta | 3 | ~8 hs | HU-01 |

## 3. Historias de Usuario, Criterios de Aceptación y Subtareas Técnicas

### HU-01 — Crear categoría
* **Descripción:** Como administrador, quiero crear nuevas categorías con código, nombre, descripción, tipo, estado y orden, para poder clasificar correctamente los reclamos y comunicados.
* **Criterios de aceptación:**
  * **Creación exitosa:** *Dado* que el administrador completa todos los campos obligatorios, *cuando* envía el formulario, *entonces* el sistema crea la categoría y muestra un mensaje de éxito.
  * **Código único:** *Dado* que ya existe una categoría con el mismo código, *cuando* el administrador intenta crear una nueva, *entonces* el sistema rechaza la operación y muestra un error.
  * **Nombre único:** *Dado* que ya existe una categoría con el mismo nombre, *cuando* se intenta crear otra, *entonces* el sistema muestra un mensaje de conflicto.
  * **Validación de datos:** *Dado* que faltan campos obligatorios o contienen valores inválidos, *cuando* se envía el formulario, *entonces* el sistema muestra errores de validación y no crea la categoría.

### HU-02 — Modificar categoría
* **Descripción:** Como administrador, quiero editar los datos de una categoría (nombre, descripción, tipo, estado y orden), para mantener la información actualizada sin perder consistencia.
* **Criterios de aceptación:** Verificar edición de atributos permitidos, preservación de unicidad/consistencia y manejo de errores de validación al guardar.

### HU-03 — Baja lógica de categoría
* **Descripción:** Como administrador, quiero desactivar una categoría, para que deje de estar disponible sin eliminarla físicamente del sistema.
* **Criterios de aceptación:** Verificar desactivación lógica sin borrado físico de registros ni pérdida de integridad referencial con publicaciones/reclamos históricos.

### HU-04 — Listar categorías
* **Descripción:** Como administrador, quiero visualizar un listado de categorías con su código, tipo, estado y orden, para gestionarlas de forma clara y organizada.
* **Criterios de aceptación:** Verificar visualización del listado con código, tipo, estado y orden.

### HU-05 — Filtrar categorías
* **Descripción:** Como administrador, quiero filtrar categorías por tipo y estado, para encontrar rápidamente la información que necesito.
* **Criterios de aceptación:** Verificar filtrado por tipo y estado en la gestión de categorías.

### HU-06 — Uso en formularios de reclamos
* **Descripción:** Como ciudadano, quiero ver las categorías activas correspondientes a reclamos, ordenadas por prioridad y con su descripción, para seleccionar correctamente el problema que estoy reportando.
* **Criterios de aceptación:** Verificar obtención de categorías activas válidas según tipo (`reclamo` / `ambos`) y estado, ordenadas y con su descripción.
* **Subtareas técnicas:**
  * Implementar lógica de obtención de categorías válidas según tipo y estado (Backend - 4 hs).
  * Desarrollar componente de selección de categorías en formulario (Frontend - 5 hs).
  * Integrar con API y mostrar información adicional (Frontend - 3 hs).
  * Realizar pruebas de selección (Pruebas - 2 hs).
  * **Total:** 14 hs.

### HU-07 — Navegación y filtrado de información
* **Descripción:** Como ciudadano, quiero poder visualizar reclamos y comunicados organizados por categoría, para encontrar rápidamente la información relevante según mi interés.
* **Criterios de aceptación:**
  * **Filtrado por categoría:** *Dado* que el usuario navega reclamos o comunicados, *cuando* selecciona una categoría, *entonces* el sistema muestra solo los elementos asociados.
  * **Visualización organizada:** *Dado* que existen múltiples categorías, *cuando* se visualizan los datos, *entonces* se encuentran organizados de forma clara.
* **Subtareas técnicas:**
  * Implementar filtrado por categoría en consultas (Backend - 3 hs).
  * Incorporar filtros por categoría en la interfaz (Frontend - 5 hs).
  * Integrar navegación filtrada (Frontend - 1 hs).
  * Realizar pruebas de navegación (Pruebas - 1 hs).
  * **Total:** 10 hs.

### HU-08 — Clasificación de comunicados
* **Descripción:** Como institución, quiero seleccionar una categoría al crear un comunicado, para organizar la información que publico y facilitar su búsqueda por parte de los ciudadanos.
* **Criterios de aceptación:**
  * **Selección de categoría:** *Dado* que la institución crea un comunicado, *cuando* completa el formulario, *entonces* puede seleccionar una categoría válida.
  * **Validación de tipo:** *Dado* que se selecciona una categoría, *cuando* se guarda el comunicado, *entonces* el sistema valida que sea de tipo “comunicado” o “ambos”.
  * **Guardado correcto:** *Dado* que los datos son válidos, *cuando* se envía el formulario, *entonces* el comunicado se guarda con su categoría asociada.
* **Subtareas técnicas:**
  * Adaptar modelo y base de datos para vincular categorías con comunicados (Backend - 4 hs).
  * Implementar validaciones de tipo en backend (Backend - 2 hs).
  * Incorporar selección de categorías en formulario de comunicados (Frontend - 5 hs).
  * Integrar con API (Frontend - 2 hs).
  * Realizar pruebas de clasificación (Pruebas - 1 hs).
  * **Total:** 14 hs.

### HU-09 — Orden de visualización
* **Descripción:** Como usuario, quiero que las categorías se muestren ordenadas según su prioridad, para acceder más fácilmente a las más relevantes.
* **Criterios de aceptación:**
  * **Orden aplicado:** *Dado* que existen categorías con distinto orden, *cuando* se muestran en el sistema, *entonces* se respeta el orden definido.
* **Subtareas técnicas:**
  * Implementar lógica de ordenamiento en backend (Backend - 2 hs).
  * Ajustar visualización respetando el orden (Frontend - 2 hs).
  * Realizar pruebas de orden (Pruebas - 2 hs).
  * **Total:** 6 hs.

### HU-10 — Validación de integridad
* **Descripción:** Como sistema, quiero validar que las categorías sean únicas y consistentes, para evitar duplicaciones y mantener la integridad de los datos.
* **Criterios de aceptación:**
  * **Código autogenerado e inmutable:** El código (`CAT-XXX`) se autogenera automáticamente al crear la categoría y es inmutable en edición (el campo está deshabilitado en UI y se ignora si se envía al editar).
  * **Nombre único:** *Dado* que se ingresa un nombre duplicado, *cuando* se intenta guardar, *entonces* el sistema muestra un error.
  * **Formato válido:** *Dado* que los datos no cumplen el formato esperado, *cuando* se envían, *entonces* el sistema los rechaza.
* **Subtareas técnicas:**
  * Implementar validaciones de unicidad y consistencia en backend (Backend - 4 hs).
  * Implementar validaciones en frontend (Frontend - 4 hs).
  * Realizar pruebas de validaciones (Pruebas - 2 hs).
  * **Total:** 10 hs.

### HU-11 — Reglas de visibilidad
* **Descripción:** Como sistema, quiero mostrar únicamente las categorías activas y correspondientes al tipo de entidad (reclamo o comunicado), para garantizar una experiencia coherente al usuario.
* **Criterios de aceptación:**
  * **Filtro por estado:** *Dado* que existen categorías activas e inactivas, *cuando* se consultan desde formularios, *entonces* solo se muestran las activas.
  * **Filtro por tipo:** *Dado* que se accede desde un reclamo o comunicado, *cuando* se cargan las categorías, *entonces* el sistema muestra solo las correspondientes al tipo.

## 4. Referencia Complementaria del Material de Cátedra (US-01 a US-07 / HU12-HU17)
En las guías de clase y materiales de referencia del ABM de Soporte también se contemplan escenarios específicos adicionales para verificar que estén cubiertos o contemplados en el dominio:
* **Edición con código inmutable:** *Dado* la vista “Editar categoría Red”, *cuando* el admin cambia el Nombre a “Red y conectividad” y guarda, *entonces* el sistema confirma y el listado refleja el nuevo nombre; el campo código permanece deshabilitado/inmutable y el backend lo ignora ante modificaciones.
* **Endpoints complementarios implementados:** `GET /api/admin/categorias/siguiente-orden`, `PUT /api/admin/categorias/reordenar`, `GET /api/admin/categorias/:id/asignacion` y `DELETE /api/admin/categorias/:id` (con validación de referencias).
* **Baja lógica y reactivación:** *Dado* una categoría activa, *cuando* el admin pulsa “Desactivar” y confirma en el modal, *entonces* el sistema la marca como inactiva, la oculta de altas nuevas y la muestra con estado “Inactiva” en el listado; *dado* una categoría inactiva, *cuando* el admin pulsa “Reactivar”, *entonces* vuelve a habilitarse si cumple validaciones.
* **Consulta y sin resultados:** *Dado* el listado de categorías, *cuando* se filtra y busca un texto sin coincidencias (ej. “XYZ”), *entonces* muestra lista vacía con el mensaje “Sin resultados”.
* **Detalle y conteo de referencias:** Mostrar atributos de la categoría y conteo de registros/tickets referenciados, asegurando permisos de administrador para ABM y respetando restricciones de solo lectura / acceso denegado para usuarios sin permisos.