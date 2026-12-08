# Auditoría Técnica y de Seguridad — Sprint 1: Inicio de Sesión y Gestión de Usuarios (ReportARG)

> [!NOTE]
> **Alcance y última actualización:** Auditoría contrastando el código fuente real de `reportarg-api` y `report-arg` (rama `develop`), los esquemas/migraciones SQL y las especificaciones de [sprint-1-autenticacion-usuarios.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-1-autenticacion-usuarios.md) y [sprint-3-ajustes-seguridad-testing.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md).
> **Actualizado el 08/12/2026** tras el merge de `refactor/sprint1-auth-ux` (PR #21 backend y PR #25 frontend) y los fixes de cierre en `develop`. Al final del documento (Sección 5) se detalla claramente **todo lo que falta hacer** para el equipo.

---

## Resumen Ejecutivo de Trazabilidad

| HU | Título | Estado Actual | Observación Principal |
| :--- | :--- | :--- | :--- |
| **HU-01** | Selección de tipo de cuenta | **Resuelto / Completo** | Pantalla `/auth` rediseñada con `PublicNavbar` y `TermsModal` real (sin links `#`). |
| **HU-02** | Registro de ciudadano | **Resuelto / Completo** | Validaciones unificadas, padrón completo de localidades (`limit=1500` + tildes + retry), envío SMTP antes del `commit` (rollback limpio) y protección TOCTOU en borradores. *(`/solicitud-activacion` se completa al mergear `CITY-05`.)* |
| **HU-03** | Registro de institución | **Resuelto** *(falta decidir adjunto)* | Layout duplicado corregido, CUIT (módulo 11) + teléfono + contraseña fuerte validados en front y back, y tests agregados. Solo queda definir si se suma carga de documentación respaldatoria o se actualiza el doc. |
| **HU-04** | Validaciones del sistema | **Resuelto** *(salvo `/profile`)* | Contraseña fuerte (`>= 8`, mayúscula, número) unificada en registros y `reset-password` (Zod + back), y mínimo `8` alineado en alta Admin. Quedan validaciones de `/profile` (ver Sección 5.1). |
| **HU-05** | Confirmación por email | **Resuelto** *(alinear doc)* | OTP generado con `crypto.randomInt`, bloqueo `429` tras 5 intentos fallidos, feedback + cooldown 60s + `onPaste`, eliminado código muerto `enviarConfirmacion` y tests agregados. Solo falta reflejar OTP en el doc de Sprint 1. |
| **HU-06** | Verificación de instituciones | **Implementado completo** | Ciclo completo auditado. Solo queda pendiente agregar guarda en `rechazar` sobre instituciones ya verificadas/principales. |
| **HU-07** | Inicio de sesión con credenciales | **Resuelto** *(salvo OAuth / refresh pendiente)* | Limpia contraseña al fallar, respeta `callbackUrl` y `SessionExpired`, `accessToken` `15m` con auto-refresh server-side, revocación en `signOut`, oculta `refreshToken` del cliente, corta sesiones zombi y muestra errores amigables en español. Quedan ajustes de OAuth Google/Facebook y sesión avanzada (ver Secciones 5.2 y 5.3). |
| **HU-08** | Recuperación de contraseña | **Resuelto** | Contraseña fuerte en front y back, JWT de un solo uso (`pwdFp`), validación de `activo` y `email_verified`, cero flash inicial. *(En `forgot-password` se decidió mantener respuesta explícita `404`/`403`.)* |
| **HU-09** | Gestión de roles y permisos | **Implementado completo** | RBAC real desde BD en `authMiddleware`, `middleware.js` fail-closed, `UsuarioRoleModal` con guardas anti auto-degradación. *(Pendiente endurecer `trigger === "update"` de NextAuth — Sección 5.3.)* |
| **HU-10** | Edición de perfil | **Pendiente** *(ver Sección 5.1)* | Siguen pendientes: bug de truncamiento de nombre institucional, errores silenciados como `"Error de conexión"`, largos `VARCHAR` en backend y marcado por campo. |
| **HU-11** | Eliminación de cuenta | **Parcial** *(alinear doc)* | Baja lógica desde Panel Admin implementada (`activo = 0`) con modal y auditoría. Auto-eliminación propia desde `/profile` no implementada (aclarar alcance en doc). |

---

## 1. Trazabilidad por Historia de Usuario (HU-01 a HU-11)

### HU-01 — Selección de tipo de cuenta
* **Estado real:** `Implementado completo`
* **Archivos involucrados:**
  * [src/app/auth/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/auth/page.js#L1-L5)
  * [src/components/auth/AccountTypeSelector.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/AccountTypeSelector.jsx#L9-L195)
  * [src/components/landing/LandingNav.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/landing/LandingNav.jsx#L17-L18)
* **Evaluación de Criterios de Aceptación:**
  * *Selección de tipo:* **Cumple.** Muestra claramente las tarjetas **“Ciudadano”** e **“Institución”** con descripción y estados seleccionados (`AccountTypeSelector.jsx:82-123`). Si se intenta continuar sin elegir, muestra aviso `"Antes de continuar, elegí un tipo de cuenta."` (`L125-129`).
  * *Redirección correcta:* **Cumple.** Al confirmar con `"Continuar →"` navega a `/register/citizen` o `/register/institution` (`L139-142`).
* **Detalle menor:** Los enlaces del footer (`Privacidad`, `Términos`, `Ayuda`) apuntan a `#` (`L191-193`). No hay tests unitarios de este componente.

---

### HU-02 — Registro de ciudadano
* **Estado real:** `Implementado completo` *(con enlace roto en caso borde de ciudad inactiva)*
* **Archivos involucrados:**
  * Frontend: [src/app/(auth)/register/citizen/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/%28auth%29/register/citizen/page.js#L1-L5), [src/components/auth/CiudadanoRegister.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/CiudadanoRegister.jsx#L1-L288), [src/utils/schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js#L103-L123)
  * Backend: [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L17), [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L53-L86), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L209-L305)
* **Evaluación de Criterios de Aceptación:**
  * *Registro exitoso:* **Cumple.** Captura `nombre`, `apellido`, `email`, `password`, `confirmPassword`, `provincia`, `ciudad` (Combobox INDEC vía `GET /ciudades/localidades`), `zona` y `acceptTerms`. Crea registros en `usuarios` y `ciudadanos` dentro de una transacción, genera OTP de 6 dígitos y redirige a `/verify?email=...`. Si el correo existía pero estaba sin verificar (`email_verified = 0`), sobrescribe el borrador cleanly (`authService.js:251-261`).
  * *Campos inválidos:* **Cumple.** Valida con `citizenRegisterSchema` (Zod + `react-hook-form`) mostrando errores debajo de cada campo, y en backend valida campos obligatorios, formato email, `password.length >= 8`, unicidad de email (`400`) y existencia de la localidad (`400 CIUDAD_INEXISTENTE`).
* **Defectos detectados:**
  * Si la ciudad elegida no está activa (`ciudad_activa === false`), tras verificar email la pantalla ofrece un botón hacia `/solicitud-activacion?...` ([VerifyEmail.jsx:127](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/VerifyEmail.jsx#L127)), **ruta inexistente (404)**.
  * En [authService.js:285-286](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L285-L286), `connection.commit()` se ejecuta **antes** del envío SMTP; si falla el email, el `catch` intenta hacer `rollback()` sobre una transacción ya commiteada y devuelve `500`, dejando la cuenta creada sin OTP enviado.

---

### HU-03 — Registro de institución
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Frontend: [src/app/(auth)/register/institution/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/%28auth%29/register/institution/page.js#L1-L5), [src/components/auth/InstitucionRegister.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/InstitucionRegister.jsx#L1-L359), [src/utils/schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js#L51-L71) y [L125-L149](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js#L125-L149)
  * Backend: [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L18), [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L88-L112), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L307-L386)
* **Evaluación de Criterios de Aceptación:**
  * *Registro institucional exitoso:* **Parcial.** Persiste `usuarios` (`tipo_usuario = 'institucion'`, `email_verified = 0`) e `instituciones` (`status = 'pending'`, `verificada = 0`, `cuit`, `nombre_contacto`, `id_ciudad` resuelta o creada inactiva vía `findOrCreateCity`). **Falta la subida de documentación respaldatoria en Cloudinary** mencionada en [sprint-1-autenticacion-usuarios.md:5](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-1-autenticacion-usuarios.md#L5) y referenciada en [InstitucionRejectModal.jsx:61](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/instituciones/InstitucionRejectModal.jsx#L61).
  * *Datos inválidos:* **Parcial.** En frontend, Zod valida CUIT con formato `XX-XXXXXXXX-X` y dígito verificador AFIP (módulo 11) + `phoneRegex` + dirección. **En backend (`authController.js:88-100`) solo verifica presencia de campos, email y `password >= 8`**, sin validar formato/dígito de CUIT, unicidad de CUIT ni formato de teléfono.
* **Bug visual grave detectado:** En [InstitucionRegister.jsx:144-183](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/InstitucionRegister.jsx#L144-L183), el componente envuelve el contenido en `<AuthSplitLayout>` (que ya renderiza `.login-right` y `.login-form`), muestra `<StepIndicator currentStep={step} />` congelado en `1` (`L71`) con el subtítulo erróneo `'¿Dónde está ubicada físicamente?'` (`L161`), y luego **anida un segundo `<div className="login-right"><div className="login-form login-form-register">`**, duplicando encabezado y logo mobile.
* **Cobertura de tests:** **0 tests** en backend y **0 tests** en frontend para registro institucional.

---

### HU-04 — Validaciones del sistema
* **Estado real:** `Parcial / Incompleto`
* **Archivos involucrados:**
  * Frontend: [src/utils/schemas.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/utils/schemas.js#L1-L165), [Login.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/Login.jsx#L30-L37), [CiudadanoRegister.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/CiudadanoRegister.jsx#L51-L52), [InstitucionRegister.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/InstitucionRegister.jsx#L62-L63), [ResetPassword.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/ResetPassword.jsx#L43-L46), [UsuarioForm.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioForm.jsx#L86-L107)
  * Backend: [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L3-L161), [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L11-L36)
* **Evaluación de Criterios de Aceptación:**
  * *Email inválido:* **Cumple** en login, registro ciudadano, registro institución, forgot-password y perfil.
  * *Contraseña débil:* **Parcial / Inconsistente.**
    * Registro frontend (Zod): exige `>= 8` caracteres, 1 mayúscula y 1 número (`schemas.js:110-113, 132-135`).
    * Registro backend: exige solo `password.length >= 8` (sin mayúscula ni número, `authController.js:64, 99`).
    * **Reset password (`ResetPassword.jsx:43-46` y `authController.js:35-51`):** **NO valida longitud mínima ni complejidad** ni en frontend ni en backend (permite restablecer contraseña a `"1"`), a pesar de existir `validateNewPassword` sin usar en `schemas.js:90-101`.
    * **Alta de usuario desde Admin (`UsuarioForm.jsx:102` y `adminUsuarioController.js:84`):** permite contraseñas de **6 caracteres**, pero **`loginSchema` (`schemas.js:11`) exige mínimo 8 caracteres** → el usuario creado por admin con 6–7 caracteres queda bloqueado para iniciar sesión en el frontend.
  * *Campos obligatorios vacíos y unicidad de email:* **Cumple** en registros y edición. **Inconsistencia menor de códigos HTTP:** email duplicado devuelve `400` en registro público (`authService.js:215, 313`) y `409` en admin/perfil (`adminUsuarioController.js:106, 193, 426`).
  * *Uso real de Zod:* Instalado (`zod ^4.4.1`), pero aplicado solo en **3 formularios** (`Login`, `CiudadanoRegister`, `InstitucionRegister`). El resto (`ResetPassword`, `VerifyEmail`, `ProfilePage`, `UsuarioForm`, `InstitucionEstadoSolicitudView`) usa validaciones manuales.

---

### HU-05 — Confirmación por email
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Frontend: [src/app/(auth)/verify/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/%28auth%29/verify/page.js#L1-L5), [src/components/auth/VerifyEmail.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/VerifyEmail.jsx#L1-L188)
  * Backend: [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L19-L20), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L18-L19) y [L388-L419](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L388-L419), [emailService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/emailService.js#L49-L91)
* **Evaluación de Criterios de Aceptación:**
  * *Envío de email:* **Cumple** mediante Nodemailer (`enviarCodigoVerificacion`).
  * *Confirmación exitosa:* **Discrepancia documental/funcional.** El CA dice *"Cuando el usuario hace clic en el enlace, entonces la cuenta se activa"*, pero el flujo real implementado usa **código OTP de 6 dígitos** (expiración 15 min) ingresado en `/verify` (`POST /api/auth/verify-email`). La función `emailService.enviarConfirmacion(email, token)` con enlace a `/verify-email?token=...` ([emailService.js:70-91](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/emailService.js#L70-L91)) es **código muerto** y la ruta `/verify-email` no existe en frontend.
* **Debilidades técnicas y de UX:**
  * `generateOTP` usa `Math.random()` en lugar de `crypto.randomInt` ([authService.js:18](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L18)).
  * Sin rate limiting ni límite de intentos fallidos sobre el OTP de 6 dígitos.
  * `VerifyEmail.jsx:83-91` (`handleResend`): no muestra toast de confirmación al reenviar, no deshabilita el botón ni tiene cooldown, y los inputs no soportan pegar (`onPaste`) un código de 6 dígitos.
  * **0 tests** en backend y frontend para `verify-email` y `resend-code`.

---

### HU-06 — Verificación de instituciones
* **Estado real:** `Implementado completo`
* **Archivos involucrados:**
  * Backend: [institucionRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionRoutes.js#L1-L15), [institucionController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionController.js#L35-L182), [institucionModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionModel.js#L207-L288) y [L499-L838](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionModel.js#L499-L838), [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L14-L15)
  * Frontend: [src/app/admin/solicitudes/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/admin/solicitudes/page.js), [InstitucionTable.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/instituciones/InstitucionTable.jsx), [InstitucionRejectModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/instituciones/InstitucionRejectModal.jsx), [InstitucionDetailModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/instituciones/InstitucionDetailModal.jsx), [InstitucionEstadoSolicitudView.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/institucion/InstitucionEstadoSolicitudView.jsx), [src/app/institucion/layout.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/institucion/layout.js)
* **Evaluación de Criterios de Aceptación:**
  * *Estado pendiente:* **Cumple.** Al registrarse queda con `verificada = 0, status = 'pending'`. Las rutas operativas institucionales quedan bloqueadas en backend (`403 INSTITUCION_NO_VERIFICADA` en `authMiddleware.js:122-127, 154-159`) y en UI (`institucion/layout.js:109-127`, `InstitucionEstadoSolicitudView.jsx`).
  * *Verificación:* **Cumple.** `PUT /api/admin/instituciones/:id/verificar` actualiza atómicamente `verificada = 1, status = 'approved'`, registra auditoría `VERIFICAR_INSTITUCION` y envía email de aprobación (`enviarAprobacionInstitucion`).
  * *Institución rechazada:* **Cumple.** `PUT /api/admin/instituciones/:id/rechazar` exige motivo obligatorio (`400` si falta), guarda `status = 'rejected'`, `motivo_rechazo`, `fecha_rechazo`, registra auditoría, revoca `refresh_tokens`, envía email con el motivo (`enviarRechazoInstitucion`), muestra el motivo y cuenta regresiva de 7 días en UI, y habilita reenvío corregido (`PUT /api/auth/me/institucion-solicitud`) o reconversión a ciudadano (`POST /api/auth/me/convertir-a-ciudadano`).
* **Detalle a fortalecer:** `PUT /api/admin/instituciones/:id/rechazar` ([institucionController.js:71-110](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/instituciones/institucionController.js#L71-L110)) no impide rechazar una institución que ya fue verificada (`verificada = 1`) o que es principal de una ciudad activa (protección que sí existe en `PATCH /estado`).

---

### HU-07 — Inicio de sesión con credenciales
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Frontend: [src/app/(auth)/login/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/%28auth%29/login/page.js#L1-L5), [Login.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/Login.jsx#L1-L200), [nextauth route.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js#L1-L158), [AppNavbar.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/layout/AppNavbar.jsx#L59), [apiClient.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/apiClient.js#L67-L121)
  * Backend: [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L142-L225), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L138-L151) y [L421-L664](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L421-L664)
* **Evaluación de Criterios de Aceptación:**
  * *Credenciales válidas:* **Cumple.** Autentica vía NextAuth `CredentialsProvider` contra `POST /api/auth/login`, redirige según rol (`/admin`, `/institucion`, `/ciudadano`) y muestra el nombre del usuario en la barra superior (`AppNavbar.jsx:59` y `AdminNavbar.jsx`).
  * *Credenciales incorrectas:* **Parcial / No cumple 100% el CA.** Muestra `toast.error` y permanece en la pantalla sin redirigir (`Login.jsx:62-63`), pero **NO limpia el campo de contraseña** (`setValue('password', '')` / `resetField('password')` nunca se invoca).
  * *Cuenta no activada:* **Cumple.** Backend retorna `403 EMAIL_NO_VERIFICADO` (`authService.js:429-431`); `Login.jsx:48-61` detecta el error, reenvía código y redirige a `/verify?email=...`. *(Nota de seguridad: `activo` y `email_verified` se validan antes de `bcrypt.compare`, lo que permite enumerar cuentas deshabilitadas/no verificadas sin conocer la contraseña).*
* **Otras brechas relevantes en sesión/tokens:**
  * **Refresh token no utilizado en frontend:** `NextAuth` almacena `refreshToken`, pero [apiClient.js:74-86](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/apiClient.js#L74-L86) jamás llama a `POST /api/auth/refresh` ante un `401`; redirige directo a `/login?error=SessionExpired` sin ejecutar `signOut()`.
  * **Inconsistencia de TTL del `accessToken`:** al loguear emite `expiresIn: '7d'` ([authService.js:143](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L143)), pero al refrescar emite `expiresIn: '15m'` ([authService.js:651](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L651)).
  * `Login.jsx` ignora `?callbackUrl=` y `?error=SessionExpired` de la URL.
  * `FacebookProvider` solicita solo `scope: "public_profile"` (sin `email`) y los providers OAuth tienen fallbacks `"mock-*"` ([route.js:50-58](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js#L50-L58)); además el callback `signIn` de OAuth no mapea `foto`, `institucionVerificada` ni `institucionStatus` (`L95-99`).

---

### HU-08 — Recuperación de contraseña
* **Estado real:** `Con discrepancias`
* **Archivos involucrados:**
  * Frontend: [src/app/(auth)/reset-password/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/%28auth%29/reset-password/page.js#L1-L5), [ResetPassword.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/ResetPassword.jsx#L1-L215), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/authService.js#L45-L58)
  * Backend: [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L21-L22), [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L13-L51), [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L153-L207), [emailService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/emailService.js#L153-L175)
* **Evaluación de Criterios de Aceptación:**
  * *Solicitud y envío de enlace:* **Cumple funcionalmente**, pero **INCUMPLE seguridad anti-enumeración:** `POST /api/auth/forgot-password` devuelve **`404` ("No existe una cuenta registrada con ese correo")** y **`403` ("La cuenta está deshabilitada")** ([authService.js:167-168](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L167-L168)) en lugar de un mensaje genérico `200` *"Si el correo está registrado, te enviamos un enlace..."*. (Nota: este `404`/`403` está actualmente testeado en [tests/auth/password-reset.test.js:63-85](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/auth/password-reset.test.js#L63-L85)).
  * *Token y restablecimiento:* **Parcial.** Valida JWT con `purpose: 'password-reset'` (30 min), hashea nueva contraseña con `bcrypt(10)` y revoca `refresh_tokens` (`authService.js:205-206`). **Brechas:**
    1. No valida longitud mínima ni complejidad de `newPassword` ni en frontend (`ResetPassword.jsx:43-46`) ni en backend (`authController.js:35-51`).
    2. El JWT de reset es **stateless y reutilizable** durante 30 minutos (no se invalida tras el primer uso).
    3. `resetPassword` no verifica si `user.activo === 1` antes de actualizar la contraseña.

---

### HU-09 — Gestión de roles y permisos
* **Estado real:** `Implementado completo`
* **Archivos involucrados:**
  * Backend: [authMiddleware.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/middlewares/authMiddleware.js#L1-L174), [roles.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/constants/roles.js#L1-L32), [app.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L28-L61), [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L218-L285)
  * Frontend: [src/middleware.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/middleware.js#L1-L47), [AdminShell.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/layout/AdminShell.jsx#L15-L20), [UsuarioTable.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioTable.jsx), [UsuarioRoleModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioRoleModal.jsx), [apiClient.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/apiClient.js#L89-L112)
* **Evaluación de Criterios de Aceptación:**
  * **Cumple integralmente.** Los 3 roles canónicos (`ciudadano`, `institucion`, `admin`) se validan contra la base de datos en cada request en `authMiddleware.js` (ignorando el `role` del JWT si cambió), con `401` para no autenticados y `403 ROL_NO_AUTORIZADO` para rol insuficiente.
  * El admin puede alternar `ciudadano` ↔ `admin` desde [UsuarioRoleModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioRoleModal.jsx) (`PUT /api/admin/usuarios/:id/rol`), registrando auditoría y revocando `refresh_tokens`, con bloqueo tanto en frontend como en backend para auto-degradación y para convertir cuentas hacia/desde `institucion`.
  * En frontend, `src/middleware.js` protege `/admin/*`, `/institucion/*`, `/ciudadano/*` y `/profile` con fail-closed en producción si falta `NEXTAUTH_SECRET`, y `apiClient.js` redirige automáticamente ante `403 ROL_NO_AUTORIZADO`.

---

### HU-10 — Edición de perfil
* **Estado real:** `Con discrepancias` *(contiene bug funcional grave para instituciones)*
* **Archivos involucrados:**
  * Frontend: [src/app/profile/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L1-L521), [uploadService.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/services/uploadService.js#L1-L16)
  * Backend: [authRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/authRoutes.js#L7-L9), [adminProfileRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/adminProfileRoutes.js#L1-L8), [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L11-L36) y [L378-L461](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L378-L461), [uploadRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/admin/uploadRoutes.js), [uploadController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/admin/uploadController.js)
* **Evaluación de Criterios de Aceptación:**
  * *Edición exitosa:* **Cumple para ciudadanos/admin, BUG para instituciones.** Muestra modal de confirmación, persiste vía `PATCH /api/auth/me/perfil`, muestra banner verde `"Perfil actualizado correctamente"` y sincroniza NextAuth con `update(...)`.
    * **BUG REAL (`profile/page.js:81-82, 177-178`):** Para una institución (`u.nombre_ciudadano` es `null`), el formulario inicializa `nombre: u.nombre?.split(" ")[0]`. Como el campo `apellido` está oculto para instituciones (`L288`), `"Municipalidad de Viale"` se carga como `"Municipalidad"` y al guardar **trunca permanentemente el nombre de la institución**.
  * *Avatar / Imagen:* **Cumple para usuarios verificados/ciudadanos/admin.** `POST /api/admin/upload/foto` está montado antes de `requireAdmin` en [app.js:33-38](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L33-L38) con `requireRole(ADMIN, CIUDADANO, INSTITUCION)`, sube a Cloudinary y guarda la URL. *(Limitaciones: las instituciones **no verificadas** reciben `403` al intentar subir avatar porque `requireRole` exige `institucion_verificada`; además [AdminNavbar.jsx:341-350](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/layout/AdminNavbar.jsx#L341-L350) solo muestra iniciales y no renderiza la foto del admin).*
  * *Datos inválidos:* **Parcial.** Muestra un banner rojo superior con el primer error (`profile/page.js:121-125`), pero **no resalta individualmente cada input erróneo**. Además, en el `catch` de `confirmarGuardado` (`L166-167`) y `handleCambiarPassword` (`L210-211`) se ignora `err.response?.data?.mensaje`, mostrando siempre `"Error de conexión"` incluso ante un `409` (email duplicado) o `400` (contraseña actual incorrecta).
  * *Desfasaje de longitudes:* `adminUsuarioController.js` valida `nombre`/`apellido`/`tipo` hasta `100`, `telefono` hasta `25` y `direccion` hasta `160`, pero MySQL define `VARCHAR(50)`, `VARCHAR(20)` y `VARCHAR(150)` → produce `ER_DATA_TOO_LONG` (`500`).
  * *Cambio de email sin re-verificación:* Si el usuario cambia su `email` en `/profile`, se actualiza directo en BD manteniendo `email_verified = 1`.

---

### HU-11 — Eliminación de cuenta
* **Estado real:** `Parcial / Incompleto` *(cumple perspectiva Admin de `sprint-1-autenticacion-usuarios.md`, ausente como auto-eliminación propia)*
* **Archivos involucrados:**
  * Backend (Admin): [adminUsuarioRoutes.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/adminUsuarioRoutes.js#L11) y [L14](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/routes/adminUsuarioRoutes.js#L14), [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L288-L367), [usuarioModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L325-L335)
  * Frontend (Admin): [UsuarioTable.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioTable.jsx#L198-L240), [UsuarioStatusModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioStatusModal.jsx#L1-L81)
* **Evaluación de Criterios de Aceptación:**
  * *Baja lógica desde Panel Admin (según redactado en [sprint-1-autenticacion-usuarios.md:133-135](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-1-autenticacion-usuarios.md#L133-L135)):* **Cumple.** Desde `/admin/users` el administrador abre [UsuarioStatusModal.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioStatusModal.jsx) (modal de confirmación con motivo opcional), llama a `PATCH /api/admin/usuarios/:id/estado` (`activo = 0`), revoca `refresh_tokens`, registra auditoría e impide auto-inhabilitación. También existe `DELETE /api/admin/usuarios/:id` que ejecuta `UserModel.delete(id)` → `setEstado(id, false)` (baja lógica, nunca `DELETE FROM usuarios`, preservando integridad referencial), aunque ese endpoint `DELETE` no registra auditoría ni se consume desde el frontend.
  * *Auto-eliminación de cuenta propia desde `/profile`:* **No encontrado.** En [profile/page.js:350-397](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L350-L397) solo hay tarjetas de `"Cambiar contraseña"` y `"Cerrar sesión"`. No existe botón de baja propia, modal ni endpoint `DELETE /api/auth/me`. *(Conviene aclarar esto en la defensa apoyándose en la redacción de HU-11 como historia del rol Administrador).*

---

## 2. Coherencia con Base de Datos y Migraciones

### 2.1 Resumen de tablas principales
Archivos revisados: [bdreportarg.sql](file:///c:/Users/usuario/Desktop/reportARG/bdreportarg.sql), [schema_completo_inicial.sql](file:///c:/Users/usuario/Desktop/reportARG/schema_completo_inicial.sql) y [reportarg-api/migrations/001..014](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/REGLAS_MIGRACIONES.md).

| Tabla | PK / FKs | Restricciones `UNIQUE` | Estados / ENUMs | Observaciones Clave |
| :--- | :--- | :--- | :--- | :--- |
| **`usuarios`** | PK `id_usuario`; `id_ciudad` (FK `ON DELETE SET NULL` en `schema_completo_inicial.sql`, **sin FK** en `001`) | `UNIQUE(email)` | `tipo_usuario ENUM('ciudadano','institucion','admin')`, `auth_provider ENUM('local','google','facebook')`, `activo TINYINT(1)`, `email_verified TINYINT(1) DEFAULT 0` | `provider_id` existe pero **nunca se guarda ni lee**. No hay columna `deleted_at`. |
| **`ciudadanos`** | PK `id_ciudadano`; FK `id_usuario → usuarios` (`RESTRICT` en `bdreportarg.sql`, `CASCADE` en `schema_completo_inicial.sql`) | `UNIQUE(id_usuario)` (nullable) | — | `nombre`/`apellido` son `VARCHAR(50)`; `013` pasa `provincia`/`ciudad` a `NULL`. |
| **`instituciones`** | PK `id_institucion`; FK `id_usuario → usuarios`; FK `id_ciudad → ciudades` (`ON DELETE RESTRICT` + `NOT NULL` en `004`) | `UNIQUE(id_usuario)`. **Sin `UNIQUE(cuit)`** ni restricción única en BD para `es_principal` por ciudad | `verificada TINYINT(1)`, `status ENUM('pending','approved','rejected')`, `motivo_rechazo`, `fecha_rechazo`, `cuit`, `nombre_contacto` (`013`) | **No existe columna de documentación/constancia.** `tipo` `VARCHAR(50)`, `telefono` `VARCHAR(20)`, `direccion` `VARCHAR(150)`. |
| **`refresh_tokens`** | PK `id`; FK `id_usuario → usuarios ON DELETE CASCADE` | `UNIQUE(token)` en `bdreportarg.sql:486`, **perdida** en `schema_completo_inicial.sql:233-243` | `user_type ENUM('ciudadano','institucion','admin')` | `token` es `VARCHAR(255)` en `bdreportarg.sql` (muy cerca del largo real de un JWT, riesgo de truncamiento con emails largos) vs `VARCHAR(500)` en `schema_completo_inicial.sql` sin migración intermedia. |
| **Tokens de verificación / reset** | No hay tablas separadas | — | Verificación: columnas `verification_code VARCHAR(6)` + `verification_expires` en `usuarios`. Reset: **JWT stateless** (sin columnas en BD). | Coherente con OTP, pero impide invalidar un JWT de reset tras usarlo. |

### 2.2 Inconsistencias críticas BD ↔ Backend ↔ Migraciones

> [!CAUTION]
> **Bug Crítico #1 — Usuarios creados desde `/admin/users/new` quedan bloqueados e invisibles:**
> [usuarioModel.js:227-230](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L227-L230) (`createWithProfile`) y [L269-L272](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L269-L272) (`create`) insertan en `usuarios` **omitiendo la columna `email_verified`**, cuyo `DEFAULT` en SQL es `0` ([bdreportarg.sql:541](file:///c:/Users/usuario/Desktop/reportARG/bdreportarg.sql#L541)). Consecuencia doble: el usuario creado por un admin **no puede iniciar sesión** (`403 EMAIL_NO_VERIFICADO`) y **no aparece en `GET /api/admin/usuarios`** (`WHERE COALESCE(u.email_verified, 1) = 1`, [usuarioModel.js:57](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L57)).

1. **Divergencia de políticas `ON DELETE` entre `bdreportarg.sql` y `schema_completo_inicial.sql`:**
   * Como la aplicación aplica baja lógica (`activo = 0`), la integridad referencial se preserva siempre.
   * Sin embargo, en `schema_completo_inicial.sql`, las tablas `ciudadanos`, `instituciones`, `reclamos`, `reclamos_historial`, `comentarios` y `notificaciones` tienen `ON DELETE CASCADE` sobre `usuarios`: un `DELETE FROM usuarios` manual destruiría reclamos e historial inmutable.
2. **Fallback `'usuario'` fuera del `ENUM` SQL:**
   * [usuarioModel.js:31](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L31) usa `tipo_usuario || 'usuario'`, valor que **no existe** en `ENUM('ciudadano','institucion','admin')` (fallaría en MySQL strict mode si algún caller lo omite). Asimismo [ciudadService.js:361](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/ciudadService.js#L361) consulta `IN ('ciudadano', 'usuario')`.
3. **Desfasaje de largos `VARCHAR` en validación de perfil:**
   * `adminUsuarioController.js` permite `nombre`/`apellido`/`tipo` hasta `100`, `telefono` hasta `25`, `direccion` hasta `160`, pero MySQL limita a `50`, `20` y `150` respectivamente.
4. **Cadena de migraciones frágil desde cero:**
   * `001` crea `id_ciudad` sin FKs, pero `004` hace `DROP FOREIGN KEY fk_instituciones_ciudad` / `fk_reclamos_ciudad` sin verificar existencia.
   * `schema_completo_inicial.sql` no incluye `008`, `009`, `011`, `012` ni `013` (sin `013`, cualquier request autenticado falla en `authMiddleware.js:18` por `Unknown column 'i.fecha_rechazo'`).
   * `006_nuevas_instituciones_responsables.sql` inserta instituciones sin `email_verified = 1`, `verificada = 1` ni `status = 'approved'`.
   * `014_seed_reclamos_muni_viale_sprint5.sql` incluye datos demo en `/migrations` contradiciendo [REGLAS_MIGRACIONES.md:71-74](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/migrations/REGLAS_MIGRACIONES.md#L71-L74), y la tabla `schema_migrations` documentada allí no tiene script `CREATE TABLE`.
   * `notificacionModel.js:36-43` consulta `COALESCE(n.fecha_creacion, n.fecha)`, lo que falla si `notificaciones` se creó desde cero con `008` (que no tiene columna `fecha`).
5. **Desajuste menor en `getStats` de usuarios:** [usuarioModel.js:338-349](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L338-L349) cuenta usuarios sin filtrar `email_verified = 1`, mientras `getAll` sí filtra, generando diferencia entre el KPI total y el listado si existen borradores sin verificar.

---

## 3. Seguridad y Ajustes Heredados de Sprint 3 en este Módulo

### 3.1 Controles verificados y sólidos
* **Unificación de `req.user`:** **100% cumplido.** Definido en [authMiddleware.js:71-82](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/middlewares/authMiddleware.js#L71-L82) con `{ id, email, role, id_ciudad, id_ciudad_declarada, ciudad_activa, id_institucion, institucion_verificada, institucion_status, fecha_rechazo }`. Búsqueda exhaustiva en todo `reportarg-api/src/`: **0 referencias legacy** a `req.user.id_usuario`, `tipo_usuario`, `rol` o `userId`.
* **Validación en tiempo real contra BD (mejora sobre la deuda de Sprint 3):**
  * [sprint-3-ajustes-seguridad-testing.md:65](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md#L65) todavía reporta como deuda técnica que un usuario desactivado conservaba el JWT válido por 15 minutos.
  * **Estado real actual:** **YA RESUELTO.** [authMiddleware.js:15-56](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/middlewares/authMiddleware.js#L15-L56) consulta la tabla `usuarios` + `instituciones` en cada petición: si `activo = 0` devuelve `401` de inmediato, si cambió el rol en BD ignora el `role` del JWT y aplica el rol real (`403 ROL_NO_AUTORIZADO`), y si vencieron los 7 días de una institución rechazada la desactiva y devuelve `401`. *(Conviene actualizar esa línea del doc de Sprint 3 o explicarlo como mejora posterior de ADMIN-01 en la defensa).*
* **Matriz `401` / `403`:** Correctamente separada en `verifyToken` (`401` por token ausente/inválido/expirado/usuario inactivo) y `requireRole` / `requireAdmin` / `requireInstitucion` (`403` por rol insuficiente o institución no verificada).
* **Protección contra IDOR en perfil y usuarios:** **Cumplida.**
  * `GET /api/auth/me`, `PATCH /api/auth/me/perfil`, `POST /api/auth/me/cambiar-password`, `PATCH /api/admin/usuarios/me/perfil` y `POST /api/admin/usuarios/me/cambiar-password` resuelven siempre `req.user.id` (sin parámetro `:id` manipulable).
  * Todas las rutas `/api/admin/usuarios/:id*` están detrás de `app.use('/api/admin', verifyToken, requireAdmin)` ([app.js:43](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/app.js#L43)).
* **Secretos y Fail-Closed en Frontend:** `NEXTAUTH_SECRET` sin fallback hardcodeado en [route.js:150](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js#L150) y respuesta `500` fail-closed en producción en [middleware.js:6-17](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/middleware.js#L6-L17). Validado por [tests/security.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/security.test.js).
* **Login social validado server-side:** [authService.js:495-592](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L495-L592) verifica los tokens directamente contra Google (`tokeninfo`/`userinfo` + `aud` + `email_verified`) y Facebook, rechaza suplantación de email (`401`) y no reactiva cuentas deshabilitadas (`403`).

### 3.2 Estado de la deuda técnica de seguridad (actualizado)
1. **✅ RESUELTO — Rate Limiting:** Implementado en `securityMiddleware.js` + `authRoutes.js` (20/15 min en `/login` y `/social-login`; 10/15 min en `/register-*`, `/verify-email`, `/resend-code`, `/forgot-password`, `/reset-password`) con `429` + `Retry-After` y `app.set('trust proxy', 1)` en `app.js`.
2. **✅ RESUELTO — CORS por whitelist:** Reemplazado `cors()` abierto por `buildCorsOptions()` con `ALLOWED_ORIGINS` / `FRONTEND_URL` (más `localhost` en desarrollo).
3. **✅ RESUELTO — Headers de seguridad HTTP:** Agregado `securityHeaders` en `securityMiddleware.js` + `app.disable('x-powered-by')` + `express.json({ limit: '1mb' })`.
4. **✅ RESUELTO (parcial por decisión) — Enumeración de usuarios:**
   * En `POST /api/auth/login`, `bcrypt.compare` ahora se ejecuta **antes** de verificar `activo` / `email_verified`.
   * En `POST /api/auth/forgot-password` se decidió mantener respuesta explícita `404`/`403` para dar mejor feedback al usuario (evaluar si conviene dejar nota para la defensa).
5. **✅ RESUELTO — JWT de `reset-password` de un solo uso y TTL alineado:** Reset JWT incorpora `pwdFp` (se invalida al cambiar la contraseña), `accessToken` alineado a `15m` con auto-refresh server-side en NextAuth, revocación en `events.signOut` y `refreshToken` oculto del cliente.
6. **✅ RESUELTO — OTP seguro:** `generateOTP` migrado a `crypto.randomInt(100000, 1000000)` + bloqueo `429` tras 5 intentos fallidos.
7. **✅ RESUELTO (parcial) — Sanitización HTML en emails:** `escapeHtml()` agregado en `emailService.js`. *(Queda pendiente validar esquema de URL en `foto` dentro de `actualizarPerfil` — Sección 5.1.)*
8. **⏳ PENDIENTE — Homogeneización de respuestas de error:** Conviven `{ error }` (en `authController`) y `{ ok: false, mensaje }` (en `adminUsuarioController` y `errorHandler`). *(En frontend, `getFriendlyAuthErrorMessage` ya normaliza ambos formatos para Auth.)*

---

## 4. Hallazgos, Bugs y Riesgos para la Defensa del Final de PP3

### 4.1 Lo que está SÓLIDO para defender en el examen final
* **Arquitectura modular y separación por responsabilidades:** módulos bien delimitados (`usuarios`, `instituciones`, `admin`), middlewares centralizados (`authMiddleware`, `errorHandler`), cliente HTTP único (`apiClient.js`) con interceptor de seguridad y caché de sesión.
* **Control de acceso en tiempo real (defensa en profundidad):** doble barrera (Next.js `middleware.js` + Express `authMiddleware.js` validando rol, estado `activo` y verificación institucional directamente contra MySQL en cada request) + revocación inmediata de `refresh_tokens`.
* **Ciclo de vida institucional completo y auditado:** tabla `admin_auditoria` con actor, motivo y snapshots JSON, protección de institución principal de ciudad activa, ventana de gracia de 7 días tras rechazo, reenvío corregido y reconversión a ciudadano.
* **Cobertura de tests de seguridad y regresión destacable:** `tests/security/access.test.js`, `tests/security/security-integrity.test.js`, `tests/auth/login.test.js`, `tests/auth/password-reset.test.js`, `tests/admin/admin-users.test.js`, `tests/admin/admin-institutions.test.js` (backend) y `tests/security.test.js`, `tests/admin-regression.test.js`, `tests/admin-modularization.test.js` (frontend, 64/64 tests pasando).
* **Prevención de IDOR y baja lógica:** identidad tomada siempre del JWT (`req.user.id`), sin `DELETE` físicos de usuarios, preservando historial y relaciones.

### 4.2 Seguimiento de bugs priorizados (Resueltos vs Pendientes)

| Prioridad | Bug | Ubicación | Estado |
| :---: | :--- | :--- | :---: |
| **P0 (Crítico)** | **Alta de usuario desde Admin crea cuenta con `email_verified = 0`** | [usuarioModel.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/models/usuarioModel.js#L236-L239) | **✅ Resuelto** (`email_verified = 1` en `createWithProfile`; `UserModel.create` eliminado) |
| **P0 (Crítico)** | **Edición de perfil trunca el nombre oficial de instituciones** | [profile/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L81-L82) | **⏳ Pendiente** *(Sección 5.1)* |
| **P0 (Crítico)** | **Layout duplicado y subtítulo erróneo en Registro de Institución** | [InstitucionRegister.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/InstitucionRegister.jsx) | **✅ Resuelto** |
| **P1 (Alto)** | **Validación faltante de contraseña en `reset-password` (front + back)** | [ResetPassword.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/ResetPassword.jsx), [authController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L60-L84) | **✅ Resuelto** |
| **P1 (Alto)** | **Desfasaje password mínimo `6` (Admin) vs `8` (Login Zod)** | [UsuarioForm.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/admin/usuarios/UsuarioForm.jsx#L100-L105), [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L85-L87) | **✅ Resuelto** (mínimo `8` en front y back) |
| **P1 (Alto)** | **Errores del backend silenciados como `"Error de conexión"` en `/profile`** | [profile/page.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L166-L167) | **⏳ Pendiente** *(Sección 5.1)* |
| **P1 (Alto)** | **Enlace 404 a `/solicitud-activacion`** | [VerifyEmail.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/VerifyEmail.jsx) | **🔄 En rama `CITY-05`** *(se resuelve al mergear `feature/CITY-05-solicitud-activacion`)* |
| **P1 (Alto)** | **`forgot-password` expone existencia de emails (`404`/`403`)** | [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L171-L181) | **ℹ️ Decisión explícita** *(se mantuvo `404`/`403` por UX)* |
| **P2 (Medio)** | **`Login.jsx` no limpia el input `password` tras credenciales incorrectas** | [Login.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/Login.jsx#L116) | **✅ Resuelto** |
| **P2 (Medio)** | **Validación de largos de perfil supera `VARCHAR` de MySQL** | [adminUsuarioController.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L15-L32) | **⏳ Pendiente** *(Sección 5.1)* |
| **P2 (Medio)** | **`VerifyEmail.jsx` sin feedback ni cooldown al reenviar código** | [VerifyEmail.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/VerifyEmail.jsx) | **✅ Resuelto** |
| **P2 (Medio)** | **Commit de registro ejecutado antes del envío SMTP** | [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js) | **✅ Resuelto** |
| **P2 (Medio)** | **`accessToken` de `7d` en login vs `15m` en refresh + falta de consumo de refresh token** | [authService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js), [route.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js) | **✅ Resuelto** *(ver nota de instituciones pendientes en Sección 5.3)* |
| **P2 (Medio)** | **`ciudadService.js` pasa `datosAnteriores` en vez de `datosPrevios` a auditoría** | [ciudadService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/ciudadService.js#L715-L853) | **✅ Resuelto** (3 ocurrencias corregidas) |

### 4.3 Estado de limpieza de código muerto e inconsistencias menores
* **✅ RESUELTO — Frontend (código muerto y CSS):** Eliminados `CiudadanoDataStep.jsx`, `CiudadanoLocationStep.jsx`, `InstitucionDataStep.jsx`, `InstitucionLocationStep.jsx`, `src/hooks/useAuth.js`, `src/app/auth/layout.js`, `reset-password.css`, `login.css`, `institution-register.css`, `authService.getProvincias` y funciones obsoletas de `schemas.js`. Consolidado `auth.css` sin colisiones con `brand.css`.
* **✅ RESUELTO — Backend (código muerto):** Eliminados `emailService.enviarConfirmacion`, `UserModel.create` y fallback `'usuario'` (reemplazado por `'ciudadano'`).
* **✅ RESUELTO — Default prop `AppNavbar.jsx`:** Corregido `profileLink = "/profile"` en [AppNavbar.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/layout/AppNavbar.jsx#L17).
* **✅ RESUELTO — Warning de `next/image` en `/logo.png`:** Ajustadas dimensiones intrínsecas (`1920×1080`) y `style` en `AdminSidebar.jsx`, `AppSidebar.jsx` y `AuthSplitLayout.jsx`.
* **✅ RESUELTO — Tests de Auth:** Agregados [tests/auth.test.js](file:///c:/Users/usuario/Desktop/reportARG/report-arg/tests/auth.test.js) (frontend) y [tests/auth/auth-flows.test.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/tests/auth/auth-flows.test.js) (backend). *(Quedan pendientes tests de `/profile` y `cambiar-password`.)*

---

## 5. Pendientes para el equipo (Qué falta hacer)

Esta sección concentra todo lo que **todavía queda abierto** para que cada integrante pueda tomar su parte sin pisarse:

### 5.1 Edición de Perfil (`/profile` — HU-10)
1. **[Crítico — P0] Truncamiento del nombre oficial de instituciones:**
   * En [profile/page.js:81-82](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L81-L82), para cuentas `institucion` (`u.nombre_ciudadano` es `null`), `nombre` se inicializa con `u.nombre?.split(" ")[0]` y como el input `apellido` está oculto, `"Municipalidad de Viale"` se trunca a `"Municipalidad"` al guardar.
   * **Qué hacer:** Si el rol es `institucion`, cargar `nombre: u.nombre || ""` completo (sin `split(" ")[0]`) y mantener `apellido: ""`.
2. **[Alto — P1] Errores del backend silenciados como `"Error de conexión"`:**
   * En [profile/page.js:166-167](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L166-L167) y [L210-L211](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/profile/page.js#L210-L211), el `catch` ignora `err.response?.data?.mensaje` y siempre muestra `"Error de conexión"` (incluso ante `409` email duplicado o `400` contraseña actual incorrecta).
   * **Qué hacer:** Usar `getFriendlyAuthErrorMessage(err, "Error al guardar el perfil")` (de `src/utils/authErrorMessages.js`).
3. **[Medio — P2] Desfasaje de largos `VARCHAR` y validación de URL en `foto`:**
   * En [adminUsuarioController.js:15-32](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/adminUsuarioController.js#L15-L32), se permiten hasta `100` chars en `nombre`/`apellido`/`tipo`, `25` en `telefono` y `160` en `direccion`, pero MySQL define `VARCHAR(50)`, `VARCHAR(20)` y `VARCHAR(150)` (causando `500 ER_DATA_TOO_LONG`). Además falta validar esquema `http(s)://` o ruta segura en `foto`.
4. **[Menor] UX / Validaciones visuales y avatar:**
   * Resaltar errores debajo de cada campo en `/profile` (hoy solo muestra un banner superior).
   * Evaluar si cambiar `email` desde `/profile` debe requerir re-verificación o dejar documentada la regla actual.
   * En `AdminNavbar.jsx:341-350`, renderizar la foto de perfil del admin si existe (hoy solo muestra iniciales).
   * Evaluar si una institución pendiente (`verificada = 0`) debería poder subir avatar en `POST /api/admin/upload/foto`.
   * Agregar tests de `/profile` y `cambiar-password`.

### 5.2 OAuth Social (Google y Facebook)
1. **[Crítico — Seguridad] Validar aplicación destino (`aud` / `app_id`) contra Confused Deputy:**
   * En [authService.js:74-141](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L74-L141):
     * **Google:** cuando llega un `accessToken` en lugar de un `idToken` JWT, `/userinfo` no devuelve `aud` y se salta el chequeo de `GOOGLE_CLIENT_ID`. Validar con `oauth2.googleapis.com/tokeninfo?access_token=...` para comprobar `aud`/`azp`.
     * **Facebook:** validar `app_id === FACEBOOK_CLIENT_ID` (vía `graph.facebook.com/app?access_token=...` o `/debug_token`) antes de aceptar el token.
2. **[Medio — Seguridad] Pre-account takeover residual en `socialLogin`:**
   * En [authService.js:667-698](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L667-L698): si alguien preregistró un correo ajeno sin verificar vía `register-institution` (o `register-citizen`) y luego el dueño entra con Google/Facebook, hoy rota la contraseña pero conserva `tipo_usuario`/`instituciones`/`ciudadanos` del borrador. Debe resetear en transacción a `tipo_usuario = 'ciudadano'`, `id_ciudad = NULL`, limpiar filas previas e insertar perfil ciudadano limpio.
3. **[Medio — Contrato/UX] Facebook `scope` + email sintético + manejo de errores en `signIn` social:**
   * En [route.js:107-155](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js#L107-L155):
     * No fabricar `facebook-<id>@reportarg.social` en el frontend (enviar `email: user.email || null`) para evitar `401 IDENTIDAD_EXTERNA_INVALIDA` si Graph API devuelve el email real del usuario.
     * Envolver `fetch` y `response.json()` del callback `signIn` social con `getFriendlyAuthErrorMessage` (igual que ya se hizo en `authorize`).
     * Revisar `callbackUrl || '/ciudadano'` en `handleSocialLogin` ([Login.jsx](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/Login.jsx)) para cuentas `admin` que entren por OAuth.
     * Quitar fallbacks `"mock-google-id"` / `"mock-facebook-id"` en producción.

### 5.3 Sesión avanzada y permisos (NextAuth + Refresh)
1. **[Crítico — Bug funcional] `refreshToken` expulsa a instituciones pendientes/rechazadas (<7 días) a los 14 minutos:**
   * En [authService.js:791-799](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/services/authService.js#L791-L799), `refreshToken()` revoca la sesión si `institucion_verificada !== 1`. Con `accessToken` de `15m` y auto-refresh a los `14m`, cualquier institución pendiente queda deslogueada mientras revisa su estado en `/institucion`.
   * **Qué hacer:** Reemplazar ese bloqueo por la misma regla de gracia de 7 días tras rechazo (`status === 'rejected'` y `> 7d`) que ya usan `login()` y `authMiddleware`.
2. **[Crítico — Seguridad] Endurecer `trigger === "update"` en NextAuth:**
   * En [route.js:176-194](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/app/api/auth/%5B...nextauth%5D/route.js#L176-L194), `update()` hoy acepta `role`, `institucionVerificada` e `institucionStatus` directo desde el cliente.
   * **Qué hacer:** Revalidar server-side contra `GET /api/auth/me` con `session?.accessToken || token.accessToken`, verificar que `id_usuario === Number(token.userId)` y actualizar claims solo desde la respuesta confiable del backend.

### 5.4 Pendientes menores, Base de Datos y Documentación para la defensa
* **Integración `CITY-05`:** Mergear `feature/CITY-05-solicitud-activacion` en `develop` para habilitar `/solicitud-activacion`.
* **HU-06 (Instituciones):** En `PUT /api/admin/instituciones/:id/rechazar` (`institucionController.js:71-110`), impedir rechazar una institución ya verificada (`verificada = 1`) o principal de una ciudad activa.
* **Ajustes menores de código (Fase 3):**
  * [LandingFlow.jsx:18-26](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/landing/LandingFlow.jsx#L18-L26): sacar `<motion.span className="lnd-flow-line">` fuera del `<ol>` a un wrapper relativo (HTML válido / accesibilidad).
  * [VerifyEmail.jsx:48](file:///c:/Users/usuario/Desktop/reportARG/report-arg/src/components/auth/VerifyEmail.jsx#L48): permitir distribuir 6 dígitos en `handleChange` para autocompletado nativo mobile (`one-time-code`).
  * [authController.js:36, 87, 123](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/modules/usuarios/controllers/authController.js#L36): usar `req.body || {}` en `forgotPassword`, `registerCitizen` y `registerInstitution`.
  * [emailService.js](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/src/services/emailService.js): quitar `/` final en `FRONTEND_URL` para evitar `//reset-password` y limpiar mocks muertos de `src/config/emailService.js` en `tests/auth/password-reset.test.js`.
* **Base de Datos y Migraciones:**
  * Alinear divergencias entre `bdreportarg.sql`, `schema_completo_inicial.sql` y `migrations/001..014` (`refresh_tokens.token VARCHAR(500)` + `UNIQUE`, `DROP FOREIGN KEY` condicional en `004`, crear `schema_migrations`, mover seed demo de `014` fuera de `/migrations`, revisar `COALESCE(n.fecha_creacion, n.fecha)` en `notificacionModel.js`).
* **Documentación (antes de la defensa de PP3):**
  * [sprint-1-autenticacion-usuarios.md](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-1-autenticacion-usuarios.md): definir/aclarar **HU-03** (si se suma adjunto documental en Cloudinary o se verifica solo por CUIT/datos oficiales), **HU-05** (implementado con código OTP de 6 dígitos en `/verify` en lugar de link) y **HU-11** (baja lógica administrativa desde `/admin/users`).
  * [sprint-3-ajustes-seguridad-testing.md:65](file:///c:/Users/usuario/Desktop/reportARG/reportarg-api/docs/sprint-3-ajustes-seguridad-testing.md#L65): marcar como resuelta la deuda de "JWT válido 15m tras desactivar usuario" (ahora validado en tiempo real contra BD en `authMiddleware.js`).
