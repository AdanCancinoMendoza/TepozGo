import { Controller, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { NOTIFICATION_EVENTS } from '@app/common';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(private readonly service: NotificationsService) {}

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
    await this.service.sendPushToUser(
      data.passengerId,
      `Nueva oferta de $${data.offeredPriceMxn} MXN`,
      `${data.driverName} (${data.taxiNumber}) llega en ~${data.etaMinutes} min.`,
      { type: NOTIFICATION_EVENTS.OFFER_CREATED, rideId: data.rideId },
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
    }
  }

  @EventPattern(NOTIFICATION_EVENTS.SEND_OTP_SMS)
  async onSendOtpSms(@Payload() data: { phone: string; code: string; ttlSeconds: number }) {
    await this.service.sendOtpSms(data.phone, data.code, data.ttlSeconds);
  }

  @EventPattern(NOTIFICATION_EVENTS.SAFETY_SOS_TRIGGERED)
  async onSosTriggered(@Payload() data: Record<string, unknown>) {
    this.logger.error(`🚨 ALERTA SOS RECIBIDA: ${JSON.stringify(data)}`);
  }
}
