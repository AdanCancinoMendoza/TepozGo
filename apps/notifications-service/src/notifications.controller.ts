import { Controller, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { NOTIFICATION_EVENTS } from '@app/common';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(private readonly service: NotificationsService) {}

  @EventPattern(NOTIFICATION_EVENTS.RIDE_REQUESTED)
  async onRideRequested(
    @Payload()
    data: {
      rideId: string;
      passengerName: string;
      pickupAddress: string;
      destAddress?: string;
      suggestedFareMxn: number;
      passengerCount?: number;
      isExpress?: boolean;
      driverIds?: string[];
    },
  ) {
    const seats = Math.max(1, Math.min(4, Math.round(Number(data.passengerCount ?? 1))));
    const seatsTag = seats === 4 ? ' · 4 personas (3+1)' : seats > 1 ? ` · ${seats} personas` : '';
    const title = data.isExpress
      ? '⚡ ¡Taxi Exprés solicitado!'
      : '🚕 Nueva solicitud de viaje';
    const body = data.isExpress
      ? `${data.passengerName} pide Taxi Exprés${seatsTag} en ${data.pickupAddress}. Envía tu oferta ahora.`
      : `${data.passengerName}${seatsTag} en ${data.pickupAddress} (sugerido $${data.suggestedFareMxn} MXN).`;

    await this.service.sendPushToOnlineDrivers(data.driverIds ?? [], title, body, {
      type: NOTIFICATION_EVENTS.RIDE_REQUESTED,
      rideId: data.rideId,
      passengerCount: String(seats),
      isExpress: data.isExpress ? 'true' : 'false',
    });
  }

  @EventPattern(NOTIFICATION_EVENTS.OFFER_CREATED)
  async onOfferCreated(
    @Payload()
    data: {
      rideId: string;
      passengerId: string;
      driverName: string;
      taxiNumber: string;
      offeredPriceMxn: number;
      etaMinutes: number;
    },
  ) {
    const title =
      data.offeredPriceMxn <= 0
        ? '¡Un taxista atendió tu Taxi Exprés!'
        : `Nueva oferta de $${data.offeredPriceMxn} MXN`;
    const body =
      data.offeredPriceMxn <= 0
        ? `${data.driverName} (${data.taxiNumber}, ~${data.etaMinutes} min) retomó tu solicitud. Elige cómo continuar.`
        : `${data.driverName} (${data.taxiNumber}) llega en ~${data.etaMinutes} min.`;
    await this.service.sendPushToUser(
      data.passengerId,
      title,
      body,
      { type: NOTIFICATION_EVENTS.OFFER_CREATED, rideId: data.rideId },
    );
  }

  @EventPattern(NOTIFICATION_EVENTS.OFFER_ACCEPTED)
  async onOfferAccepted(
    @Payload()
    data: {
      rideId: string;
      driverId: string;
      passengerName: string;
      pickupAddress: string;
      agreedFareMxn: number;
    },
  ) {
    const title =
      data.agreedFareMxn <= 0
        ? '¡Taxi Exprés confirmado! (Tarifa al abordar)'
        : `¡Oferta aceptada! ($${data.agreedFareMxn} MXN)`;
    await this.service.sendPushToDriver(
      data.driverId,
      title,
      `${data.passengerName} te eligió. Dirígete a ${data.pickupAddress}.`,
      { type: NOTIFICATION_EVENTS.OFFER_ACCEPTED, rideId: data.rideId },
    );
  }

  @EventPattern(NOTIFICATION_EVENTS.RIDE_APPROACHING_100M)
  async onRideApproaching(@Payload() data: { rideId: string; passengerId: string }) {
    await this.service.sendPushToUser(
      data.passengerId,
      'Tu taxi está muy cerca',
      'Tu taxista está a menos de 100 metros del punto de recogida.',
      { type: NOTIFICATION_EVENTS.RIDE_APPROACHING_100M, rideId: data.rideId },
    );
  }

  @EventPattern(NOTIFICATION_EVENTS.RIDE_ARRIVED)
  async onRideArrived(
    @Payload() data: { rideId: string; passengerId: string; taxiNumber: string },
  ) {
    await this.service.sendPushToUser(
      data.passengerId,
      '¡Tu taxi llegó!',
      `La unidad ${data.taxiNumber} te espera afuera. Comparte tu PIN al abordar.`,
      { type: NOTIFICATION_EVENTS.RIDE_ARRIVED, rideId: data.rideId },
    );
  }

  @EventPattern(NOTIFICATION_EVENTS.CHAT_MESSAGE)
  async onChatMessage(
    @Payload()
    data: { rideId: string; recipientUserId: string; senderName: string; body: string },
  ) {
    await this.service.sendPushToUser(
      data.recipientUserId,
      `Mensaje de ${data.senderName}`,
      data.body,
      { type: NOTIFICATION_EVENTS.CHAT_MESSAGE, rideId: data.rideId },
    );
  }

  @EventPattern(NOTIFICATION_EVENTS.RIDE_CANCELLED)
  async onRideCancelled(
    @Payload()
    data: {
      rideId: string;
      passengerId: string;
      driverId?: string | null;
      cancelledBy: string;
      cancelReason: string;
    },
  ) {
    if (data.cancelledBy !== data.passengerId) {
      await this.service.sendPushToUser(
        data.passengerId,
        'Viaje cancelado',
        `Motivo: ${data.cancelReason}`,
        { type: NOTIFICATION_EVENTS.RIDE_CANCELLED, rideId: data.rideId },
      );
    } else if (data.driverId) {
      await this.service.sendPushToDriver(
        data.driverId,
        'Viaje cancelado por el pasajero',
        `Motivo: ${data.cancelReason}`,
        { type: NOTIFICATION_EVENTS.RIDE_CANCELLED, rideId: data.rideId },
      );
    }
  }

  @EventPattern(NOTIFICATION_EVENTS.SEND_OTP_SMS)
  async onSendOtpSms(@Payload() data: { phone: string; code: string; ttlSeconds: number }) {
    await this.service.sendOtpSms(data.phone, data.code, data.ttlSeconds);
  }

  @EventPattern(NOTIFICATION_EVENTS.SAFETY_SOS_TRIGGERED)
  async onSosTriggered(
    @Payload()
    data: {
      eventId?: string;
      user?: { name?: string; phone?: string; emergencyContact?: string } | null;
      coords?: { lat?: number; lng?: number };
      mapsUrl?: string | null;
      shareUrl?: string | null;
      ride?: {
        id?: string;
        taxiNumber?: string;
        concessionPlate?: string;
        vehicleModel?: string;
        driverName?: string;
        driverPhone?: string;
      } | null;
    },
  ) {
    this.logger.error(`🚨 ALERTA SOS RECIBIDA: ${JSON.stringify(data)}`);

    const lines = [
      '🚨 ALERTA SOS — TEPOZGO',
      '',
      `👤 Pasajero: ${data.user?.name || 'Desconocido'}`,
      data.user?.phone ? `📱 Tel. Pasajero: ${data.user.phone}` : null,
      data.user?.emergencyContact
        ? `🆘 Contacto de seguridad: ${data.user.emergencyContact}`
        : null,
      '',
      data.ride
        ? `🚕 Taxista: ${data.ride.driverName || 'N/D'} (${data.ride.taxiNumber || 'Unidad'} · ${data.ride.concessionPlate || 'Sin placas'})`
        : '🚕 Sin viaje activo asociado',
      data.ride?.driverPhone ? `📞 Tel. Taxista: ${data.ride.driverPhone}` : null,
      '',
      data.shareUrl ? `🔴 Mapa EN VIVO: ${data.shareUrl}` : null,
      data.mapsUrl ? `📍 Google Maps: ${data.mapsUrl}` : null,
    ].filter(Boolean);

    await this.service.sendAdminTelegramAlert(lines.join('\n'));
  }
}
