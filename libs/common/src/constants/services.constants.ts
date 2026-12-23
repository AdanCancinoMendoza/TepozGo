export const SERVICE_TOKENS = {
  AUTH_USERS: 'AUTH_USERS_SERVICE',
  DRIVERS_FLEET: 'DRIVERS_FLEET_SERVICE',
  GEO_LOCATION: 'GEO_LOCATION_SERVICE',
  RIDES_BIDDING: 'RIDES_BIDDING_SERVICE',
  CHAT_SAFETY: 'CHAT_SAFETY_SERVICE',
  NOTIFICATIONS: 'NOTIFICATIONS_SERVICE',
} as const;

export const AUTH_PATTERNS = {
  GOOGLE_LOGIN: 'auth.google_login',
  SEND_OTP: 'auth.send_otp',
  VERIFY_OTP: 'auth.verify_otp',
  REGISTER: 'auth.register',
  LOGIN: 'auth.login',
  REFRESH: 'auth.refresh',
  LOGOUT: 'auth.logout',
  GET_ME: 'users.get_me',
  UPDATE_ME: 'users.update_me',
  GET_PLACES: 'users.get_places',
  UPSERT_PLACES: 'users.upsert_places',
  SAVE_FCM_TOKEN: 'users.save_fcm_token',
  RECORD_STRIKE: 'users.record_strike',
} as const;

export const DRIVERS_PATTERNS = {
  REGISTER_DRIVER: 'drivers.register',
  REGISTER_DRIVER_ACCOUNT: 'drivers.register_account',
  GET_MY_DRIVER_PROFILE: 'drivers.get_me',
  UPDATE_STATUS: 'drivers.update_status',
  UPDATE_ONLINE_STATUS: 'drivers.update_online_status',
  VERIFY_DRIVER: 'drivers.verify',
  GET_PUBLIC_PROFILE: 'drivers.get_public_profile',
  GET_UPLOAD_URL: 'drivers.get_upload_url',
  GET_WALLET: 'drivers.get_wallet',
  GET_WALLET_LEDGER: 'drivers.get_wallet_ledger',
  GET_EARNINGS: 'drivers.get_earnings',
  REQUEST_TOPUP: 'drivers.request_topup',
  GET_RATINGS: 'drivers.get_ratings',
  UPDATE_DOCUMENTS: 'drivers.update_documents',
  UPDATE_PHOTOS: 'drivers.update_photos',
  UPDATE_RATES: 'drivers.update_rates',
  GET_HISTORY_INSIGHTS: 'drivers.get_history_insights',
} as const;

export const GEO_PATTERNS = {
  UPDATE_DRIVER_LOCATION: 'geo.update_driver_location',
  NEARBY_DRIVERS: 'geo.nearby_drivers',
  ESTIMATE_FARE: 'geo.estimate_fare',
  LOCALITY_PLACES: 'geo.locality_places',
} as const;

export const SPOTS_PATTERNS = {
  NEARBY: 'spots.nearby',
  RATE: 'spots.rate',
  CREATE: 'spots.create',
  MINE: 'spots.mine',
  ADMIN_LIST: 'spots.admin_list',
  ADMIN_REVIEW: 'spots.admin_review',
} as const;

export const RIDES_PATTERNS = {
  CREATE_RIDE: 'rides.create',
  CREATE_OFFER: 'rides.create_offer',
  ACCEPT_OFFER: 'rides.accept_offer',
  REJECT_OFFER: 'rides.reject_offer',
  UPDATE_DESTINATION: 'rides.update_destination',
  UPDATE_STATUS: 'rides.update_status',
  CANCEL_RIDE: 'rides.cancel',
  RATE_RIDE: 'rides.rate',
  RATE_PASSENGER: 'rides.rate_passenger',
  GET_NEARBY_RIDES: 'rides.get_nearby',
  GET_HISTORY: 'rides.get_history',
  GET_ACTIVE: 'rides.get_active',
  GET_RIDE_BY_ID: 'rides.get_by_id',
} as const;

export const CHAT_SAFETY_PATTERNS = {
  SEND_MESSAGE: 'chat.send_message',
  GET_MESSAGES: 'chat.get_messages',
  CREATE_SHARE_LINK: 'safety.create_share_link',
  GET_SHARED_RIDE: 'safety.get_shared_ride',
  CREATE_SOS: 'safety.create_sos',
  CREATE_REPORT: 'safety.create_report',
} as const;

export const NOTIFICATION_EVENTS = {
  RIDE_REQUESTED: 'ride.requested',
  OFFER_CREATED: 'offer.created',
  OFFER_ACCEPTED: 'offer.accepted',
  RIDE_ARRIVED: 'ride.arrived',
  RIDE_APPROACHING_100M: 'ride.approaching_100m',
  CHAT_MESSAGE: 'chat.message',
  RIDE_CANCELLED: 'ride.cancelled',
  SEND_OTP_SMS: 'otp.send_sms',
  SAFETY_SOS_TRIGGERED: 'safety.sos_triggered',
} as const;

/**
 * Canal Redis Pub/Sub usado para puentear eventos (y cambios de salas)
 * desde los microservicios hacia el api-gateway (Socket.IO).
 */
export const REALTIME_CHANNEL = 'tepozgo:realtime:events';

export const SOCKET_EVENTS = {
  // Cliente -> Servidor
  DRIVER_LOCATION: 'driver:location',
  DRIVER_LOCATION_UPDATE: 'driver:location_update',
  RIDE_JOIN: 'ride:join',
  RIDE_LEAVE: 'ride:leave',
  PASSENGER_WATCH_NEARBY: 'geo:watch_nearby',
  CHAT_SEND: 'chat:send',
  CHAT_TYPING: 'chat:typing',

  // Servidor -> Cliente
  RIDE_NEW_REQUEST: 'ride:new_request',
  RIDE_OFFER_RECEIVED: 'ride:offer_received',
  RIDE_OFFER_ACCEPTED: 'ride:offer_accepted',
  RIDE_OFFER_CLOSED: 'ride:offer_closed',
  RIDE_DRIVER_LOCATION: 'ride:driver_location',
  RIDE_STATUS_CHANGED: 'ride:status_changed',
  GEO_NEARBY_DRIVERS: 'geo:nearby_drivers',
  GEO_DRIVER_UNAVAILABLE: 'geo:driver_unavailable',
  CHAT_MESSAGE: 'chat:message',
  DRIVER_RATING_UPDATED: 'driver:rating_updated',
} as const;

export const SOCKET_ROOMS = {
  user: (userId: string) => `user:${userId}`,
  driver: (driverId: string) => `driver:${driverId}`,
  ride: (rideId: string) => `ride:${rideId}`,
  driversOnline: () => 'drivers:online',
  driversAvailable: () => 'drivers:online',
} as const;
