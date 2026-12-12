import { apiRequest } from './apiClient';
import { authService } from './authService';
import { availabilityService } from './availabilityService';
import { bookingService } from './bookingService';
import { crowdService } from './crowdService';
import { checkinService } from './checkinService';
import { assistantService } from './assistantService';
import { insightsService } from './insightsService';

export { apiRequest };
export const loginStaff = authService.loginStaff;
export const interimLogin = authService.interimLogin;
export const sendPhoneOtp = authService.sendOTP;
export const verifyPhoneOtp = authService.verifyOTP;
export const logoutUser = authService.logout;

export const fetchCalendarMonth = availabilityService.getMonthCalendar;
export const fetchDateSlots = availabilityService.getAvailableSlots;
export const createBooking = bookingService.createBooking;
export const cancelBooking = bookingService.cancelBooking;
export const fetchFamilyBookings = bookingService.getBooking;
export const fetchMyBookingsByPhone = bookingService.getBookingsByPhone;
export const fetchCrowdForecast = crowdService.getForecast;

export const lookupCheckin = checkinService.lookupPass;
export const recordGateAction = checkinService.recordGateAction;
export const sendChatMessage = assistantService.sendMessage;

export const fetchAdminIntegrations = insightsService.getIntegrationsStatus;
export const fetchAdminFairness = insightsService.getFairnessInsight;
export const fetchAdminPrivacy = insightsService.getPrivacyInsight;
export const fetchAdminBookings = insightsService.getBookingsInsight;
export const syncFestivals = insightsService.syncFestivals;

export default {
  apiRequest,
  loginStaff,
  interimLogin,
  sendPhoneOtp,
  verifyPhoneOtp,
  logoutUser,
  fetchCalendarMonth,
  fetchDateSlots,
  createBooking,
  cancelBooking,
  fetchFamilyBookings,
  fetchMyBookingsByPhone,
  fetchCrowdForecast,
  lookupCheckin,
  recordGateAction,
  sendChatMessage,
  fetchAdminIntegrations,
  fetchAdminFairness,
  fetchAdminPrivacy,
  fetchAdminBookings,
  syncFestivals
};
