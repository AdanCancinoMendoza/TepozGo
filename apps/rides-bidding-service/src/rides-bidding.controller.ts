import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  CreateRideDto,
  CreateRideOfferDto,
  NearbyRidesQueryDto,
  RIDES_PATTERNS,
  RateRideDto,
  UpdateRideDestinationDto,
  UpdateRideStatusDto,
} from '@app/common';
import { RidesBiddingService } from './rides-bidding.service';

@Controller()
export class RidesBiddingController {
  constructor(private readonly service: RidesBiddingService) {}

  @MessagePattern(RIDES_PATTERNS.CREATE_RIDE)
  createRide(@Payload() data: { passengerId: string } & CreateRideDto) {
    const { passengerId, ...dto } = data;
    return this.service.createRide(passengerId, dto);
  }

  @MessagePattern(RIDES_PATTERNS.GET_NEARBY_RIDES)
  getNearbyRides(
    @Payload() query: NearbyRidesQueryDto & { userId?: string; driverId?: string | null },
  ) {
    return this.service.getNearbyRides(query);
  }

  @MessagePattern(RIDES_PATTERNS.CREATE_OFFER)
  createOffer(
    @Payload()
    data: { rideId: string; userId: string; driverId?: string | null } & CreateRideOfferDto,
  ) {
    return this.service.createOffer(data);
  }

  @MessagePattern(RIDES_PATTERNS.ACCEPT_OFFER)
  acceptOffer(@Payload() data: { rideId: string; offerId: string; passengerId: string }) {
    return this.service.acceptOffer(data.rideId, data.offerId, data.passengerId);
  }

  @MessagePattern(RIDES_PATTERNS.REJECT_OFFER)
  rejectOffer(@Payload() data: { rideId: string; offerId: string; passengerId: string }) {
    return this.service.rejectOffer(data.rideId, data.offerId, data.passengerId);
  }

  @MessagePattern(RIDES_PATTERNS.UPDATE_DESTINATION)
  updateDestination(
    @Payload() data: { rideId: string; passengerId: string } & UpdateRideDestinationDto,
  ) {
    const { rideId, passengerId, ...dto } = data;
    return this.service.updateDestination(rideId, passengerId, dto);
  }

  @MessagePattern(RIDES_PATTERNS.UPDATE_STATUS)
  updateStatus(
    @Payload()
    data: { rideId: string; userId: string; driverId?: string | null } & UpdateRideStatusDto,
  ) {
    return this.service.updateStatus(data);
  }

  @MessagePattern(RIDES_PATTERNS.CANCEL_RIDE)
  cancelRide(
    @Payload()
    data: { rideId: string; userId: string; driverId?: string | null; cancelReason: string },
  ) {
    return this.service.cancelRide(data);
  }

  @MessagePattern(RIDES_PATTERNS.RATE_RIDE)
  rateRide(@Payload() data: { rideId: string; fromUserId: string } & RateRideDto) {
    const { rideId, fromUserId, ...dto } = data;
    return this.service.rateRide(rideId, fromUserId, dto);
  }

  @MessagePattern(RIDES_PATTERNS.RATE_PASSENGER)
  ratePassenger(@Payload() data: { rideId: string; fromUserId: string } & RateRideDto) {
    const { rideId, fromUserId, ...dto } = data;
    return this.service.rateRide(rideId, fromUserId, dto);
  }

  @MessagePattern(RIDES_PATTERNS.GET_ACTIVE)
  getActive(@Payload() data: { userId: string; driverId?: string | null }) {
    return this.service.getActiveRide(data.userId, data.driverId);
  }

  @MessagePattern(RIDES_PATTERNS.GET_HISTORY)
  getHistory(@Payload() data: { userId: string; driverId?: string | null }) {
    return this.service.getHistory(data.userId, data.driverId);
  }

  @MessagePattern(RIDES_PATTERNS.GET_RIDE_BY_ID)
  getById(@Payload() data: { rideId: string; userId: string; driverId?: string | null }) {
    return this.service.getRideById(data.rideId, data.userId, data.driverId);
  }
}
