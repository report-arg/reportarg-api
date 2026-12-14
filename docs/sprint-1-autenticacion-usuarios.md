# Sprint 1: Inicio de Sesión y Gestión de Usuarios

## 1. Contexto General y Arquitectura
* **Proyecto:** ReportARG (Plataforma de comunicación ciudadana e institucional para reportes de infraestructura y servicios públicos).
* **Stack y Base de Datos:** Base de datos relacional SQL (MySQL / Railway / WorkBench). Tabla `usuarios` (con soporte para `email_verified`, `auth_provider`, contraseña nullable para login social, y eliminación lógica / estado `activo`), tablas diferenciadas de perfiles (`ciudadanos` e `instituciones` con `status` ENUM `pending` / `approved` / `rejected`), soporte multimedia en **Cloudinary** (para fotos de reclamos/comunicados), y flujo de verificación por correo electrónico (`verification_code` / `verification_expires`).
* **Validaciones y UI:** Esquemas de validación en frontend con **Zod** y diseño visual/interfaces en Figma / Canva / Mockups responsive (mobile y desktop).

## 2. Historias de Usuario, Criterios de Aceptación y Subtareas Técnicas

### HU-01 — Selección de tipo de cuenta
* **Descripción:** Como usuario nuevo, quiero elegir si deseo registrarme como ciudadano o como institución antes de completar el formulario, para ingresar únicamente los datos correspondientes a mi tipo de cuenta.
* **Criterios de aceptación:**
  * **Selección de tipo:** **Dado** que el usuario ingresa a la pantalla de registro, **cuando** visualiza las opciones disponibles, **entonces** el sistema muestra claramente “Ciudadano” e “Institución”.
  * **Redirección correcta:** **Dado** que el usuario selecciona un tipo de cuenta, **cuando** confirma su elección, **entonces** el sistema lo redirige al formulario correspondiente.
* **Subtareas técnicas:**
  * Relevar y documentar los tipos de cuenta y sus diferencias (Analista - 1 hs).
  * Diseño UX: pantalla de selección de tipo de cuenta (UX - 2 hs).
  * Implementar pantalla con opciones (botones/cards) (Dev - 2 hs).
  * Lógica de navegación según selección (Dev - 1 hs).
  * Pruebas de navegación y selección (QA - 1 hs).
  * **Total:** 7 hs.

### HU-02 — Registro de ciudadano
* **Descripción:** Como ciudadano que quiere usar ReportARG, quiero poder crear una cuenta con mis datos personales, para acceder a las funcionalidades de la plataforma.
* **Criterios de aceptación:**
  * **Registro exitoso:** **Dado** que el usuario completa nombre, apellido, provincia, ciudad, email y contraseña válidos, **cuando** envía el formulario, **entonces** el sistema crea la cuenta correctamente. *(Nota: el campo `zona` se cambió a opcional por ahora; más adelante se desarrollará de otra manera para que la app soporte zonas, actualmente no se implementa.)*
  * **Campos inválidos:** **Dado** que el usuario ingresa datos incorrectos o incompletos, **cuando** intenta registrarse, **entonces** el sistema muestra errores y no permite continuar.
* **Subtareas técnicas:**
  * Diseño UX formulario ciudadano (UX - 3 hs).
  * Implementar formulario frontend (Dev - 3 hs).
  * Validaciones frontend (Dev - 2 hs).
  * Endpoint backend registro usuario (Dev - 3 hs).
  * Manejo de errores y respuestas (Dev - 1 hs).
  * Pruebas de registro exitoso (datos válidos completos) y de campos faltantes (campos vacíos) (QA - 2 hs).
  * **Total:** 14 hs.

### HU-03 — Registro de institución
* **Descripción:** Como organización/institución, quiero registrarme con datos específicos, para poder operar oficialmente dentro de la plataforma.
* **Criterios de aceptación:**
  * **Registro institución exitoso:** **Dado** que la institución completa los datos requeridos, **cuando** envía el formulario, **entonces** el sistema registra la cuenta correctamente.
  * **Datos inválidos:** **Dado** que hay datos incorrectos, **cuando** intenta registrarse, **entonces** el sistema muestra errores.
* **Subtareas técnicas:**
  * Diseño UX formulario institución (UX - 3 hs).
  * Implementar formulario frontend (Dev - 3 hs).
  * Validaciones específicas (CUIT/email/etc.) (Dev - 2 hs).
  * Endpoint backend registro institución (Dev - 3 hs).
  * Manejo de errores (Dev - 1 hs).
  * Prueba de registro institucional exitoso y Prueba de campos faltantes (QA - 2 hs).
  * **Total:** 14 hs.

### HU-04 — Validaciones del sistema
* **Descripción:** Como administrador, quiero validar que los datos ingresados en el registro (email, contraseña, formatos, campos obligatorios) cumplan con las políticas de seguridad y consistencia, para garantizar la integridad y confiabilidad de las cuentas creadas.
* **Criterios de aceptación:**
  * **Email inválido:** **Cuando** el usuario ingresa un email incorrecto, **entonces** el sistema muestra error.
  * **Contraseña débil:** **Cuando** la contraseña no cumple requisitos, **entonces** el sistema bloquea el registro.
  * **Campos obligatorios vacíos:** **Dado** que el usuario deja campos requeridos sin completar, **cuando** intenta enviar el formulario, **entonces** el sistema señala los campos vacíos y bloquea el envío.
* **Subtareas técnicas:**
  * Definir reglas de validación (Analista - 2 hs).
  * Implementar validaciones frontend (Dev - 2 hs).
  * Implementar validaciones backend (Dev - 2 hs).
  * Mensajes de error en UI (Dev - 1 hs).
  * Pruebas de validaciones (Email con formato inválido, Contraseña débil, Email ya registrado) (QA - 3 hs).
  * **Total:** 10 hs.

### HU-05 — Confirmación por email
* **Descripción:** Como administrador, quiero enviar un correo de confirmación al usuario luego del registro, para validar que el email ingresado es real y activar la cuenta.
* **Criterios de aceptación:**
  * **Envío de email:** **Cuando** el usuario se registra, **entonces** el sistema envía un correo de confirmación.
  * **Confirmación exitosa:** **Cuando** el usuario hace clic en el enlace, **entonces** la cuenta se activa.
* **Subtareas técnicas:**
  * Diseño flujo de confirmación (Analista - 2 hs).
  * Integración servicio de email (Dev - 3 hs).
  * Generación de token (Dev - 2 hs).
  * Endpoint de verificación (Dev - 2 hs).
  * Mensajes UI (Dev - 1 hs).
  * Pruebas (QA - 2 hs).
  * **Total:** 12 hs.

### HU-06 — Verificación de instituciones
* **Descripción:** Como administrador, quiero validar la información de las instituciones registradas mediante un proceso de verificación, para otorgarles un estado de cuenta verificada que garantice su autenticidad dentro de la plataforma.
* **Criterios de aceptación:**
  * **Estado pendiente:** **Cuando** una institución se registra, **entonces** queda en estado “no verificada”.
  * **Verificación:** **Cuando** un administrador valida la institución, **entonces** el sistema actualiza su estado.
  * **Institución rechazada:** **Cuando** el administrador rechaza la verificación, **entonces** el sistema notifica a la institución con el motivo del rechazo.
* **Subtareas técnicas:**
  * Definir lógica de verificación (Analista - 2 hs).
  * Campo “verificado” en BD (Dev - 1 hs).
  * Endpoint backend verificación (Dev - 2 hs).
  * UI indicador de verificación (Dev - 2 hs).
  * Panel admin para validar (Dev - 3 hs).
  * Pruebas (QA - 2 hs).
  * **Total:** 12 hs.

### HU-07 — Inicio de Sesión con credenciales
* **Descripción:** Como usuario registrado (ciudadano o institución), quiero iniciar sesión con mis credenciales para acceder a mi cuenta de forma segura.
* **Criterios de aceptación:**
  * **Credenciales válidas:** **Dado** que el usuario está en la pantalla de inicio de sesión, **cuando** ingresa credenciales correctas y pulsa "Iniciar sesión", **entonces** el sistema carga la página principal mostrando el nombre del usuario en la barra superior.
  * **Credenciales incorrectas:** **Dado** que el usuario ingresa una contraseña incorrecta, **cuando** pulsa "Iniciar sesión", **entonces** el sistema limpia el campo de contraseña y muestra un mensaje de error en la misma pantalla, sin redirigir.
  * **Cuenta no activada:** **Dado** que el usuario existe pero no confirmó su email, **cuando** intenta iniciar sesión, **entonces** el sistema muestra un mensaje indicando que debe verificar su cuenta.
* **Subtareas técnicas:**
  * Diseño de pantalla de login (estado normal y estado de error) (UX - 2 hs).
  * Implementar formulario en frontend (email + contraseña + toggle visibilidad) (Dev - 2 hs).
  * Validaciones en frontend (campos requeridos, formato email) (Dev - 1 hs).
  * Llamada a API de autenticación y manejo de respuesta (Dev - 2 hs).
  * Lógica de redirección a pantalla principal al login exitoso (Dev - 1 hs).
  * Mostrar nombre de usuario en barra superior tras login (Dev - 1 hs).
  * Manejo de error: limpiar campo contraseña + mostrar mensaje (Dev - 1 hs).
  * **Total:** 10 hs.

### HU-08 — Recuperación de Contraseña
* **Descripción:** Como usuario que olvidó su contraseña, quiero poder solicitar un enlace de recuperación a mi correo, para volver a acceder a mi cuenta sin perder mis datos.
* **Criterios de aceptación:** Verificar en código/documentación del sprint el flujo de solicitud de enlace de recuperación por correo electrónico y restablecimiento seguro de contraseña.

### HU-09 — Gestión de Roles y Permisos
* **Descripción:** Como administrador de ReportARG, quiero poder asignar y cambiar roles a los usuarios, para controlar qué funciones puede ver y usar cada tipo de cuenta.
* **Criterios de aceptación:** Verificar en código/documentación del sprint la asignación, validación y control de roles y permisos según perfil de usuario (`ciudadano`, `institucion`, `admin`).

### HU-10 — Edición de Perfil
* **Descripción:** Como usuario registrado, quiero poder editar mis datos personales desde la sección "Mi perfil", para mantener mi información actualizada dentro de la plataforma.
* **Criterios de aceptación:**
  * **Edición exitosa:** **Dado** que el usuario abre "Mi perfil", **cuando** actualiza datos válidos y pulsa "Guardar", **entonces** el sistema muestra un mensaje verde de confirmación y refleja los cambios de inmediato.
  * **Datos inválidos:** **Dado** que el usuario ingresa datos incorrectos (ej. teléfono con letras, nombre/apellido inválidos), **cuando** intenta guardar, **entonces** la interfaz señala los campos erróneos y muestra un mensaje explicativo sin guardar los cambios. *(Nota: la modificación directa de `email` y de residencia `ciudad`/`provincia` está bloqueada en `PATCH /api/auth/me/perfil` por seguridad/territorialidad).*
* **Subtareas técnicas:**
  * Diseño UX: pantalla "Mi perfil" con avatar editable y campos (UX - 3 hs).
  * Implementar pantalla de perfil con campos editables (Dev - 2 hs).
  * Funcionalidad de edición/cambio de avatar (imagen) (Dev - 2 hs).
  * Validaciones en frontend (teléfono, email, datos requeridos) (Dev - 1 hs).
  * Endpoint backend: actualización de datos del perfil (Dev - 2 hs).
  * Mensaje verde de confirmación al guardar + señalización de errores (Dev - 1 hs).
  * Pruebas: datos válidos + datos inválidos (QA - 1 hs).
  * **Total:** 12 hs.

### HU-11 — Eliminación de Cuenta
* **Descripción:** Como administrador de la plataforma, quiero poder eliminar cuentas de usuario desde el panel de gestión, para mantener la base de usuarios ordenada y libre de cuentas inactivas o problemáticas.
* **Criterios de aceptación:** Verificar en código/documentación del sprint la eliminación lógica de cuentas de usuario sin pérdida de integridad de datos.