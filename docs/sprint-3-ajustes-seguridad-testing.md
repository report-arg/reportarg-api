# Documentación Completa - Sprint 3: Ajustes, Pruebas y Revisión

## 1. Resumen Ejecutivo
Sprint enfocado en la revisión minuciosa del código, la base de datos y la documentación de soporte técnico, corrigiendo errores, cerrando brechas de seguridad (control de acceso por roles y vulnerabilidades IDOR), estandarizando clientes HTTP, separando responsabilidades de publicaciones y configurando entornos de pruebas automatizadas y documentación API.

## 2. Mejoras Detalladas Registradas (Frontend, Infraestructura y Documentación)

### Mejora 17 - Centralización en `apiClient`
* **Tipo de Ajuste:** Frontend - Arquitectura / Seguridad.
* **Descripción del Problema:** El código usaba `fetch` nativo disperso, sin estandarizar el envío del header `Authorization` para identificar al usuario logueado en rutas protegidas.
* **Solución Implementada:** Se creó la instancia global `src/services/apiClient.js` con un interceptor de request que inyecta automáticamente el token Bearer recuperado de NextAuth.
* **Validación Realizada:** Revisión de la pestaña Network en Chrome, verificando que los llamados a `/feed` envíen el Header `Authorization`.

### Mejora 18 - Documentación (`README` y `.env.example`)
* **Tipo de Ajuste:** Frontend - Documentación.
* **Descripción del Problema:** Opacidad para levantar entornos locales desde cero por falta de manual e indicación de credenciales.
* **Solución Implementada:** Creación de `.env.example` y refactorización técnica del `README.md`.
* **Validación Realizada:** Lectura técnica del `README` comprobando exactitud de los comandos `npm run dev`.

### Mejora 19 - Pruebas Automatizadas (Configuración Base)
* **Tipo de Ajuste:** Frontend - Infraestructura.
* **Descripción del Problema:** Ausencia total de un motor para ejecutar pruebas unitarias a futuro sobre el middleware y validaciones.
* **Solución Implementada:** Instalación y configuración de Jest y RTL.
* **Validación Realizada:** Ejecución de `npm run test` (éxito al iniciar runner).

## 3. Historias Técnicas, Tareas y Criterios de Aceptación

### HU-TECH-01: Configuración del Entorno de Pruebas Unitarias del Frontend
* **Descripción:** *Como Desarrollador / Líder Técnico*, *Quiero* incorporar y configurar un entorno de pruebas unitarias basado en Jest y React Testing Library, *Para* garantizar la calidad del código, evitar regresiones silenciosas en futuras actualizaciones y preparar la plataforma para flujos de integración continua (CI/CD) seguros.
* **Criterios de Aceptación (CA):**
  * **CA 1 - Ecosistema Base:** El framework Jest y las herramientas de React Testing Library deben estar instalados en las dependencias de desarrollo (`devDependencies`).
  * **CA 2 - Archivos de Configuración:** Deben existir y estar correctamente configurados los archivos `jest.config.js` y `jest.setup.js` adaptados al entorno de Next.js.
  * **CA 3 - Script de Ejecución:** El archivo `package.json` debe exponer el script `"test": "jest"` para permitir la ejecución estandarizada desde la terminal.
  * **CA 4 - Prueba de Concepto Inicial:** Debe crearse al menos un archivo de prueba funcional (ej. `tests/constants.test.js`) que valide la correcta configuración del entorno de pruebas.
  * **CA 5 - Ejecución Exitosa:** Al ejecutar el comando `npm run test`, la suite debe ser capaz de procesar los archivos del proyecto y retornar un resultado exitoso (`PASS`) sin errores de sintaxis ni de entorno.

### SCRUM-167: Barrera de Autenticación, Autorización y Control de Acceso Core del Backend
* **Descripción:** *Como Desarrolladora Backend*, *Quiero* implementar una barrera de seguridad consistente basada en JWT y control de acceso por roles antes de llegar a los controllers, *Para* definir con claridad la accesibilidad de cada endpoint (público, autenticado o restringido por rol) y evitar la exposición accidental de funcionalidades.
* **Criterios de Aceptación (CA):**
  * **CA 1 - Estandarización de Usuario:** Contexto unificado en `req.user` conteniendo `{ id, email, role }`.
  * **CA 2 - Respuestas HTTP Estandarizadas:** Peticiones sin token o con token inválido/expirado retornan `401 Unauthorized`. Peticiones autenticadas pero con rol insuficiente retornan `403 Forbidden`.
  * **CA 3 - Middlewares Modularizados:** Implementación de `verifyToken`, `requireRole`, `requireAdmin`, `requireCiudadano` y `requireInstitucion`.
  * **CA 4 - Protección de Administración:** Protección estricta a nivel de `app.js` para toda la rama `/api/admin/*` (exceptuando endpoints contextuales de perfil/upload).
  * **CA 5 - Auditoría Integral de Rutas:** Mapeo y protección de rutas: `auth`/`feed` como públicos; creación de reclamo para ciudadano; gestión de comunicados para institución; y gestión global para admin. Reubicación de operaciones de borrado a `/api/comunicados/:id`.

### Detalle de Tareas de Seguridad y Documentación Asociadas (SCRUM-168 a SCRUM-174)
* **SCRUM-168 (Esquema de validación vigente JWT y `req.user`):** El JWT mezclaba roles (`citizen` / `ciudadano`) y un token inválido o expirado devolvía `403`. Se unificó `req.user` en `{ id, email, role }` y `401` para token ausente, inválido o vencido.
* **SCRUM-169 (Middlewares de verificación de permisos):** No existía control de rol. Se agregaron `requireRole`, `requireAdmin`, `requireCiudadano` y `requireInstitucion`. Rol válido sin permiso retorna `403`.
* **SCRUM-170 (Auditoría del esquema de rutas y protección integral en `src/routes/`):** Varias rutas de escritura eran públicas o solo con token. Se definió quién puede realizar cada operación (público / autenticado / ciudadano / institución / admin) y se movió `DELETE` de comunicados a `/api/comunicados/:id`.
* **SCRUM-171 (Proteger de forma estricta `/api/admin/*`):** Las rutas admin eran accesibles sin autenticación. Se aplicó `verifyToken` + `requireAdmin` sobre `/api/admin`, con excepciones para perfil `/me` y upload de foto.
* **SCRUM-172 (Entorno de Pruebas de Seguridad del Backend - Jest + Supertest):** No había tests. Se instaló Jest + Supertest, se separó `app.js` de `server.js` y se cubrió la matriz `401` / `403` / `200` sin usar la base de producción.
* **SCRUM-174 (Documentación OpenAPI/Swagger en `/api/docs`):** Se integró Swagger UI en `/api/docs` generado al iniciar el servidor (`npm run dev` / `npm start`), con UI pública y operaciones sensibles protegidas con JWT.

### SCRUM-151: Protección de Datos, Lógica de Negocio y Corrección de Vulnerabilidades IDOR
* **Identidad desde JWT:** Se reemplazaron datos manipulables del `body`/`query` por `req.user.id` en operaciones propias.
* **Reclamos y Mis reclamos:** Crear reclamo y consultar Mis reclamos usan el ID del JWT; `?usuario` ya no define la consulta.
* **Controllers y Models privados:** Comentarios, perfil, contraseña y notificaciones validan pertenencia de los datos antes de modificarlos.
* **Comunicados:** Se concentró la lógica en `comunicadoController` y `comunicadoModel`, separándose del flujo de reclamos.
* **Models y constantes:** `claimModel` y `comunicadoModel` diferencian publicaciones; estados y tipos se centralizaron en `publication.js`.
* **Testing IDOR:** Prueba automática con Jest + Supertest para Mis reclamos (token de usuario A con query de usuario B consulta solo datos de A).

## 4. Deuda Técnica Resuelta y Oportunidades de Mejora
* **Políticas de CORS (Resuelto):** Configurado con lista blanca (*whitelist*) de orígenes vía `ALLOWED_ORIGINS` / `FRONTEND_URL` en `securityMiddleware.js`.
* **Protección contra Fuerza Bruta (Resuelto):** `authRoutes.js` aplica `loginLimiter`, `registerLimiter` y `sensitiveAuthLimiter` mediante `createRateLimiter`.
* **Validación de Estado de Usuario en JWT (Resuelto):** `authMiddleware.js` consulta el estado `activo` y rol actual en BD en cada petición protegida (access token de `24h` por defecto), rechazando de inmediato usuarios deshabilitados.
* **Estructura de Base de Datos de Comunicados (Resuelto):** Los comunicados cuentan con tabla propia `comunicados` en MySQL (`001_sprint4_schema_reclamos.sql` y `009_comunicados_imagen.sql`).
* **Homogeneización de Respuestas HTTP (En progreso):** Convivencia de `{ error }` frente a `{ ok, mensaje }` en algunas respuestas heredadas del servidor.