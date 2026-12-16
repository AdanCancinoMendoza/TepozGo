import { Controller, Get, Header, Param } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

/**
 * Página pública ligera de seguimiento en tiempo real (`/track/:token`).
 * Cualquier familiar o administrador puede abrir el enlace desde WhatsApp/Telegram
 * sin instalar ninguna app y ver el taxi moviéndose en vivo cada 4 segundos.
 */
@SkipThrottle()
@Controller('track')
export class TrackController {
  @Get(':token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  renderLiveTrackPage(@Param('token') token: string): string {
    const safeToken = encodeURIComponent(token);
    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TepozGo · Ubicación en Vivo</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; background: #0E2252; color: #fff; min-height: 100vh; display: flex; flex-direction: column; }
    header { background: linear-gradient(135deg, #0E2252, #1F4A9A); padding: 14px 18px; border-bottom: 3px solid #F47A1F; display: flex; align-items: center; justify-content: space-between; }
    .brand { font-weight: 900; font-size: 20px; letter-spacing: -0.02em; }
    .brand span { color: #FF9642; }
    .live-pill { background: rgba(16, 185, 129, 0.2); border: 1px solid #10B981; color: #6EE7B7; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
    #sos-banner { display: none; background: #DC2626; color: #fff; padding: 12px 16px; font-weight: 800; font-size: 14px; text-align: center; }
    #map { flex: 1; min-height: 52vh; width: 100%; background: #172554; }
    .card { background: #102454; padding: 16px 18px 22px; border-top: 1px solid rgba(138, 202, 249, 0.25); }
    .row { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 10px; font-size: 13px; }
    .label { color: #8ACAF9; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
    .val { font-weight: 800; font-size: 15px; margin-top: 2px; }
    .actions { display: flex; gap: 10px; margin-top: 14px; }
    .btn { flex: 1; text-align: center; text-decoration: none; padding: 12px 14px; border-radius: 12px; font-weight: 800; font-size: 13px; color: #fff; }
    .btn-maps { background: #1F4A9A; border: 1px solid #8ACAF9; }
    .btn-911 { background: #DC2626; }
    #status-msg { text-align: center; padding: 10px; font-size: 12px; color: #BFDBFE; }
  </style>
</head>
<body>
  <header>
    <div class="brand">Tepoz<span>Go</span> · En Vivo</div>
    <div class="live-pill" id="live-pill">● Conectando...</div>
  </header>
  <div id="sos-banner">🚨 ALERTA SOS ACTIVA — El pasajero solicitó ayuda de emergencia</div>
  <div id="map"></div>
  <div class="card">
    <div class="row">
      <div>
        <div class="label">Pasajero</div>
        <div class="val" id="passenger-name">Cargando...</div>
      </div>
      <div style="text-align:right">
        <div class="label">Estado del viaje</div>
        <div class="val" id="ride-status">—</div>
      </div>
    </div>
    <div class="row">
      <div>
        <div class="label">Taxista y Unidad</div>
        <div class="val" id="driver-info">Buscando unidad...</div>
      </div>
      <div style="text-align:right">
        <div class="label">Placas</div>
        <div class="val" id="driver-plate">—</div>
      </div>
    </div>
    <div id="status-msg">Actualización automática cada 4 segundos</div>
    <div class="actions">
      <a class="btn btn-maps" id="maps-btn" href="#" target="_blank" rel="noreferrer">📍 Abrir en Google Maps</a>
      <a class="btn btn-911" href="tel:911">📞 Llamar 911</a>
    </div>
  </div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const TOKEN = "${safeToken}";
    const STATUS_ES = {
      SEARCHING: "Buscando taxi",
      APPROACHING_PICKUP: "Taxi en camino",
      ARRIVED_AT_PICKUP: "Taxi en el punto",
      IN_TRIP: "En viaje",
      COMPLETED: "Finalizado",
      CANCELLED: "Cancelado"
    };
    const map = L.map("map").setView([19.0414, -98.2063], 13);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    let taxiMarker = null;
    let pickupMarker = null;
    let fitted = false;

    async function refresh() {
      try {
        const res = await fetch("/api/v1/safety/share/" + TOKEN, { cache: "no-store" });
        if (!res.ok) {
          document.getElementById("live-pill").textContent = "Enlace expirado";
          document.getElementById("status-msg").textContent = "Este viaje ya finalizó o el enlace expiró.";
          return;
        }
        const d = await res.json();
        document.getElementById("live-pill").textContent = "● EN VIVO";
        document.getElementById("passenger-name").textContent = d.passengerName || "Pasajero";
        document.getElementById("ride-status").textContent = STATUS_ES[d.status] || d.status;
        if (d.driver) {
          document.getElementById("driver-info").textContent = (d.driver.name || "Chofer") + " · " + (d.driver.taxiNumber || "");
          document.getElementById("driver-plate").textContent = d.driver.concessionPlate || "—";
        }
        if (d.sosAlert) {
          document.getElementById("sos-banner").style.display = "block";
        }
        const lat = d.liveLocation?.lat ?? d.sosAlert?.lat ?? d.pickupLat;
        const lng = d.liveLocation?.lng ?? d.sosAlert?.lng ?? d.pickupLng;
        if (lat && lng) {
          document.getElementById("maps-btn").href = "https://maps.google.com/?q=" + lat + "," + lng;
          const taxiIcon = L.divIcon({
            className: "",
            html: '<div style="background:#F47A1F;color:#fff;padding:5px 9px;border-radius:999px;border:2px solid #fff;font-weight:900;font-size:12px;box-shadow:0 4px 12px rgba(0,0,0,0.4)">🚕 Taxi</div>',
            iconSize: [78, 28],
            iconAnchor: [39, 14]
          });
          if (!taxiMarker) {
            taxiMarker = L.marker([lat, lng], { icon: taxiIcon }).addTo(map);
          } else {
            taxiMarker.setLatLng([lat, lng]);
          }
          if (d.pickupLat && d.pickupLng && !pickupMarker) {
            pickupMarker = L.circleMarker([d.pickupLat, d.pickupLng], { radius: 8, color: "#10B981", fillOpacity: 0.9 }).addTo(map);
          }
          if (!fitted) {
            fitted = true;
            map.setView([lat, lng], 15);
          } else {
            map.panTo([lat, lng], { animate: true });
          }
        }
        document.getElementById("status-msg").textContent = "Última actualización: " + new Date().toLocaleTimeString("es-MX");
      } catch (e) {
        document.getElementById("status-msg").textContent = "Reintentando conexión...";
      }
    }
    refresh();
    setInterval(refresh, 4000);
  </script>
</body>
</html>`;
  }
}
