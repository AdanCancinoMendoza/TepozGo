import { Controller, Get, Header } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

function renderLegalHtml(title: string, badge: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="es-MX">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} · TepozGo (Inagerlis)</title>
  <style>
    :root { --cobalt:#0A2463; --blue:#1E56A0; --gold:#D4A017; --bg:#F8FAFC; --card:#FFFFFF; --text:#1E293B; --muted:#475569; --border:#E2E8F0; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:var(--bg); color:var(--text); line-height:1.65; }
    header { background:linear-gradient(135deg,#061539 0%,#0A2463 65%,#1E56A0 100%); color:#fff; padding:36px 20px 30px; border-bottom:5px solid var(--gold); }
    .wrap { max-width:860px; margin:0 auto; }
    .badge { display:inline-block; font-size:12px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:var(--gold); margin-bottom:8px; }
    h1 { margin:0 0 8px; font-size:28px; line-height:1.2; }
    .meta { margin:0; font-size:13px; color:#DBEAFE; }
    main { max-width:860px; margin:28px auto 56px; padding:0 18px; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:18px; padding:28px; box-shadow:0 4px 20px rgba(10,36,99,0.05); }
    h2 { color:var(--cobalt); font-size:19px; margin:26px 0 10px; padding-bottom:6px; border-bottom:2px solid #EEF4FC; }
    h2:first-child { margin-top:0; }
    p, li { font-size:15px; color:var(--text); }
    ul { padding-left:20px; }
    li { margin-bottom:6px; }
    .box { background:#EEF4FC; border-left:4px solid var(--cobalt); padding:14px 16px; border-radius:10px; margin:16px 0; }
    .warn { background:#FEF9E7; border-left:4px solid var(--gold); padding:14px 16px; border-radius:10px; margin:16px 0; }
    nav.links { margin-top:24px; display:flex; flex-wrap:wrap; gap:12px; font-size:13px; }
    nav.links a { color:var(--blue); font-weight:700; text-decoration:none; }
    nav.links a:hover { text-decoration:underline; }
    footer { text-align:center; padding:20px; font-size:12px; color:var(--muted); }
  </style>
</head>
<body>
  <header>
    <div class="wrap">
      <div class="badge">${badge}</div>
      <h1>${title}</h1>
      <p class="meta">TepozGo (Pasajero: mx.tepozgo.passenger · Taxista: mx.tepozgo.driver) · Desarrollado por Inagerlis · Quecholac, Puebla, México</p>
    </div>
  </header>
  <main>
    <div class="card">
      ${bodyHtml}
      <nav class="links">
        <a href="/privacy">Política de Privacidad</a>
        <a href="/terms">Términos de Uso</a>
        <a href="/delete-account">Eliminación de Cuenta y Datos</a>
      </nav>
    </div>
  </main>
  <footer>
    © ${new Date().getFullYear()} Inagerlis · TepozGo · Contacto: tepozpuebla@gmail.com · Tel. +52 249 113 7036
  </footer>
</body>
</html>`;
}

@ApiTags('Legal & Play Store')
@Controller()
export class LegalController {
  @Get('privacy')
  @Header('Content-Type', 'text/html; charset=utf-8')
  getPrivacyPolicy(): string {
    return renderLegalHtml(
      'Política de Privacidad de TepozGo',
      'TEPOZGO · INAGERLIS · VIGENTE 2026',
      `
      <h2>1. Responsable del tratamiento de datos</h2>
      <p><strong>TepozGo</strong> (aplicaciones <strong>TepozGo Pasajero</strong> y <strong>TepozGo Taxista</strong>) es operado por <strong>Adán Cancino Mendoza / Inagerlis</strong>, con domicilio operativo en Quecholac, Puebla, México.</p>
      <div class="box">
        <strong>Contacto oficial de privacidad y soporte:</strong><br/>
        Correo electrónico: <a href="mailto:tepozpuebla@gmail.com">tepozpuebla@gmail.com</a><br/>
        Teléfono / WhatsApp: +52 249 113 7036
      </div>

      <h2>2. Datos que recopilamos</h2>
      <ul>
        <li><strong>Datos de cuenta:</strong> nombre completo, correo electrónico, número de teléfono y fotografía de perfil (incluyendo datos básicos al iniciar sesión con Google Sign-In).</li>
        <li><strong>Datos de operadores concesionados (App Taxista):</strong> número económico, placas de concesión, modelo y color del vehículo, número de licencia mercantil, fotografía del operador, fotografía de la unidad y zona de operación.</li>
        <li><strong>Ubicación precisa (GPS):</strong> recopilamos coordenadas en primer plano durante la solicitud y ejecución de viajes. En la <strong>App Taxista</strong>, la ubicación puede recopilarse en <strong>segundo plano</strong> mientras el operador se mantiene "En línea" o en un viaje activo, para mostrar disponibilidad en el mapa, calcular distancias/tarifas y permitir seguimiento en vivo al pasajero.</li>
        <li><strong>Datos de viaje y seguridad:</strong> origen, destino, tarifas acordadas, historial de viajes, mensajes de chat durante el viaje, calificaciones, código PIN y contactos de confianza configurados para alertas SOS por WhatsApp.</li>
        <li><strong>Notificaciones y diagnóstico:</strong> token de Firebase Cloud Messaging (FCM) para alertas de viaje y métricas básicas de estabilidad y uso (Firebase Analytics).</li>
      </ul>

      <h2>3. Uso de la información</h2>
      <ul>
        <li>Conectar pasajeros con taxistas concesionados verificados de su zona o municipio.</li>
        <li>Calcular rutas, tiempos estimados de llegada y tarifas transparentes.</li>
        <li>Brindar herramientas de seguridad (identificación del operador, PIN de abordaje, enlace de seguimiento y botón SOS).</li>
        <li>Gestionar la verificación de operadores y el monedero prepago de comisiones de servicio.</li>
        <li>Prevenir fraudes, abusos y cumplir requerimientos legales aplicables en México (LFPDPPP).</li>
      </ul>

      <h2>4. Compartición de datos</h2>
      <p><strong>No vendemos ni alquilamos tus datos personales.</strong> Compartimos únicamente la información indispensable para prestar el servicio:</p>
      <ul>
        <li>Entre pasajero y taxista asignado: nombre, foto, calificación, datos de la unidad y ubicación durante el viaje activo.</li>
        <li>Proveedores tecnológicos de infraestructura: Google / Firebase (autenticación, notificaciones push y analítica), Supabase / PostgreSQL (almacenamiento cifrado) y Render (servidores seguros HTTPS).</li>
        <li>Autoridades competentes únicamente cuando exista un mandato legal válido.</li>
      </ul>

      <h2>5. Seguridad y conservación</h2>
      <p>Toda comunicación entre las aplicaciones y nuestros servidores viaja cifrada mediante HTTPS/TLS. Conservamos los datos mientras tu cuenta permanezca activa o durante el periodo estrictamente necesario para cumplir obligaciones fiscales, contables y de seguridad.</p>

      <h2>6. Derechos ARCO y eliminación de cuenta</h2>
      <p>Puedes ejercer tus derechos de Acceso, Rectificación, Cancelación y Oposición (ARCO) o solicitar la eliminación definitiva de tu cuenta en cualquier momento escribiendo a <a href="mailto:tepozpuebla@gmail.com">tepozpuebla@gmail.com</a> o siguiendo los pasos en <a href="/delete-account">/delete-account</a>.</p>

      <h2>7. Menores de edad</h2>
      <p>El uso de TepozGo está dirigido a personas mayores de 18 años. No recopilamos deliberadamente información de menores sin autorización de sus tutores.</p>
      `,
    );
  }

  @Get('delete-account')
  @Header('Content-Type', 'text/html; charset=utf-8')
  getDeleteAccountPage(): string {
    return renderLegalHtml(
      'Solicitud de Eliminación de Cuenta y Datos',
      'TEPOZGO · DERECHOS DE PRIVACIDAD',
      `
      <h2>¿Cómo eliminar tu cuenta de TepozGo o TepozGo Taxista?</h2>
      <p>Si deseas eliminar tu cuenta y los datos personales asociados en <strong>TepozGo Pasajero (mx.tepozgo.passenger)</strong> o <strong>TepozGo Taxista (mx.tepozgo.driver)</strong>, puedes hacerlo de forma gratuita por cualquiera de estos medios:</p>

      <div class="box">
        <strong>Opción 1 — Por correo electrónico (respuesta en menos de 48 horas hábiles):</strong><br/>
        Envía un correo a <a href="mailto:tepozpuebla@gmail.com?subject=Solicitud%20de%20eliminaci%C3%B3n%20de%20cuenta%20TepozGo">tepozpuebla@gmail.com</a> con el asunto <em>"Eliminación de cuenta TepozGo"</em> indicando tu nombre y el correo electrónico o teléfono registrado.
      </div>

      <div class="box">
        <strong>Opción 2 — Por WhatsApp de soporte:</strong><br/>
        Envía un mensaje al <strong>+52 249 113 7036</strong> desde tu número registrado solicitando la baja definitiva de tu cuenta.
      </div>

      <h2>¿Qué datos se eliminan?</h2>
      <ul>
        <li>Perfil de usuario (nombre, correo, teléfono, contraseñas cifradas y tokens de sesión).</li>
        <li>Tokens de notificaciones push (FCM) y contactos de emergencia guardados.</li>
        <li>En cuentas de taxista: fotografías del operador y de la unidad, datos de licencia y disponibilidad en el mapa.</li>
      </ul>

      <div class="warn">
        <strong>Datos que pueden conservarse de forma mínima:</strong> Por seguridad y obligaciones legales/contables, registros anonimizados de viajes completados, movimientos contables del monedero o incidentes SOS reportados pueden conservarse de forma bloqueada durante el plazo mínimo que marca la ley mexicana, sin uso comercial.
      </div>

      <h2>Plazo de atención</h2>
      <p>Una vez verificada tu identidad, completamos la eliminación de la cuenta y te enviamos confirmación en un máximo de <strong>5 días hábiles</strong>.</p>
      `,
    );
  }

  @Get('terms')
  @Header('Content-Type', 'text/html; charset=utf-8')
  getTermsPage(): string {
    return renderLegalHtml(
      'Términos y Condiciones de Uso',
      'TEPOZGO · INAGERLIS',
      `
      <h2>1. Naturaleza del servicio</h2>
      <p><strong>TepozGo</strong> es una plataforma tecnológica de intermediación que conecta a usuarios pasajeros con <strong>taxistas locales concesionados</strong> independientes. TepozGo no es una empresa transportista ni propietaria de los vehículos.</p>

      <h2>2. Uso responsable</h2>
      <ul>
        <li>Pasajeros y operadores deben proporcionar información verídica y mantener trato respetuoso durante todo el viaje.</li>
        <li>Los viajes se acuerdan con tarifa visible antes de abordar y se liquidan directamente al conductor en efectivo o el método habilitado.</li>
        <li>El uso indebido de cancelaciones reiteradas, reportes falsos o conductas inseguras puede resultar en la suspensión temporal o definitiva de la cuenta.</li>
      </ul>

      <h2>3. Operadores concesionados</h2>
      <p>Cada operador declara contar con licencia vigente y concesión local en regla. El uso de la plataforma genera una cuota fija de servicio por viaje completado conforme al saldo prepago mostrado en su monedero.</p>

      <h2>4. Contacto y soporte</h2>
      <p>Para aclaraciones, reportes o soporte técnico comunícate a <a href="mailto:tepozpuebla@gmail.com">tepozpuebla@gmail.com</a> o al <strong>+52 249 113 7036</strong>.</p>
      `,
    );
  }
}
