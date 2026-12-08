# Módulo de Notificaciones Internas (`notificaciones`)

Sistema de notificaciones in-app en tiempo real (SSE), con acumulación inteligente (`rollup`) por `group_key`, registro declarativo extensible por tipo y manejo seguro de recursos inexistentes.

## Estrategia de recursos inexistentes por tipo

Cuando un recurso asociado (`id_reclamo` o `id_institucion`) deja de existir en la base de datos (`LEFT JOIN` devuelve `NULL`), `notificacionModel.getByUsuario` consulta `missingResourceStrategy` en `notificaciones.registry.js`:

| Tipo | Entidad | Estrategia | Comportamiento |
| --- | --- | --- | --- |
| `CLAIM_STATUS_CHANGED` | `reclamo` | `MARK_STALE` | Conserva historial, marca `status = 'REVOKED'`, `is_stale = 1`, `leida = 1` y muestra *"Este contenido ya no está disponible"* sin navegar. |
| `CLAIM_RESOLVED` | `reclamo` | `MARK_STALE` | Idem. |
| `CLAIM_CANCELLED` | `reclamo` | `MARK_STALE` | Idem. |
| `CLAIM_UPDATE` | `reclamo` | `MARK_STALE` | Idem (incluye rollup de 48h). |
| `CLAIM_REASSIGNED` | `reclamo` | `MARK_STALE` | Idem. |
| `CLAIM_ASSIGNED` | `reclamo` | `MARK_STALE` | Idem. |
| `CLAIM_REOPENED` | `reclamo` | `MARK_STALE` | Idem. |
| `CLAIM_SUPPORT` | `reclamo` | `MARK_STALE` | Idem (incluye rollup de 48h). |
| `INSTITUTION_REGISTERED` | `institucion` | `MARK_STALE` | Idem (incluye rollup de 48h para admins). |
| `INSTITUTION_VERIFIED` | `institucion` | `MARK_STALE` | Idem. |
| `INSTITUTION_REJECTED` | `institucion` | `MARK_STALE` | Idem (preserva motivo de rechazo en `metadata_json`). |
| `GENERAL` | `general` | `DELETE` | Se elimina si su recurso asociado desaparece y no aporta valor histórico. |

## Cómo agregar un nuevo tipo de notificación

1. **Constante en Backend** (`src/modules/notificaciones/notificaciones.constants.js`):
   Agregar la clave en `NOTIFICATION_TYPES` (ej. `CITY_ACTIVATED: 'CITY_ACTIVATED'`).
2. **Entrada en el Registro Backend** (`src/modules/notificaciones/notificaciones.registry.js`):
   Registrar `NOTIFICATION_REGISTRY[NOTIFICATION_TYPES.CITY_ACTIVATED]` con:
   - `categoria`: `CLAIMS | INSTITUTIONS | ADMIN | GENERAL`
   - `tituloDefault`: título por defecto
   - `entityType`: `'reclamo' | 'institucion' | 'general'`
   - `missingResourceStrategy`: `MISSING_RESOURCE_STRATEGY.MARK_STALE` o `DELETE`
   - `buildTargetPath({ role, id_reclamo, id_institucion, metadata })`: ruta destino según el rol
   - `rollup`: `{ enabled: true | false, windowHours: 48, formatMessage? }`
3. **Método en `notificacionService.js`**:
   Crear un helper específico que invoque `this.crear(...)` o `this.crearOAgrupar(...)` pasando `groupKey` si acumula.
4. **Entrada en el Registro Frontend** (`report-arg/src/components/notifications/notificationRegistry.js`):
   Agregar la misma clave en `NOTIFICATION_UI_REGISTRY` con `{ icon, iconClass, badgeColor, label, actionLabel, resolveHref }`.

No se requieren `switch` ni `if/else` adicionales en controladores, campana ni vista de listado.
