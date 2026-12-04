export type Role = 'admin' | 'employee';
export type ShiftStatus = 'working' | 'break' | 'traveling' | 'closed';
export type EventType = 'clock_in' | 'start_break' | 'end_break' | 'site_depart' | 'site_arrive' | 'clock_out';
export type ValidationStatus = 'valid' | 'pending' | 'rejected';
export type Lang = 'en' | 'pt' | 'es';

export interface DaySchedule { start: string; end: string } // "07:00"
export type WeekSchedule = Partial<Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', DaySchedule | null>>;

export interface Profile {
  id: string;
  role: Role;
  full_name: string;
  username: string;
  employee_number: string | null;
  phone: string | null;
  job_title: string | null;
  team_id: string | null;
  hourly_rate: number;
  schedule: WeekSchedule;
  avatar_path: string | null;
  active: boolean;
  blocked: boolean;
  language: Lang;
  push_token: string | null;
  must_change_password: boolean;
  privacy_ack_at: string | null;
  created_at: string;
}

export interface Team { id: string; name: string }

export interface WorkSite {
  id: string;
  name: string;
  project_code: string | null;
  house_number: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  latitude: number;
  longitude: number;
  radius_m: number;
  photo_path: string | null;
  instructions: string | null;
  start_date: string | null;
  end_date: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  active: boolean;
  deleted_at: string | null;
}

export interface Shift {
  id: string;
  employee_id: string;
  status: ShiftStatus;
  current_site_id: string | null;
  clock_in_at: string;
  clock_out_at: string | null;
  has_pending: boolean;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy_m: number | null;
  last_seen_at: string | null;
  outside_area: boolean;
}

export interface TimeEvent {
  id: string;
  shift_id: string;
  employee_id: string;
  type: EventType;
  site_id: string | null;
  target_site_id: string | null;
  event_time: string;
  server_received_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  distance_m: number | null;
  is_mocked: boolean;
  source: 'app' | 'offline_sync' | 'correction' | 'manual_admin';
  validation_status: ValidationStatus;
  superseded_by: string | null;
  note: string | null;
  selfie_path: string | null;
}

export interface LocationPing {
  id: number;
  shift_id: string;
  employee_id: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  inside_area: boolean | null;
  distance_m: number | null;
  recorded_at: string;
}

export interface CorrectionRequest {
  id: string;
  employee_id: string;
  shift_id: string | null;
  work_date: string;
  event_type: EventType | null;
  requested_time: string | null;
  requested_start: string | null;
  requested_end: string | null;
  site_id: string | null;
  reason: string;
  notes: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  recipient_id: string | null;
  type: string;
  title: string;
  body: string;
  data: Record<string, any>;
  read_at: string | null;
  created_at: string;
}

export interface CompanySettings {
  company_name: string;
  timezone: string;
  week_start_dow: number;
  ot_weekly_threshold_h: number;
  ot_daily_threshold_h: number | null;
  ot_multiplier: number;
  paid_break_max_minutes: number;
  travel_pay_mode: 'paid' | 'unpaid';
  max_gps_accuracy_m: number;
  block_mocked_location: boolean;
  require_selfie: boolean;
  late_grace_minutes: number;
  max_shift_hours: number;
  forgot_clockout_minutes: number;
  location_ping_seconds: number;
  gps_lost_minutes: number;
  offline_max_age_hours: number;
  location_retention_days: number;
}

export interface DailyHoursRow {
  employee_id: string;
  work_date: string; // YYYY-MM-DD
  site_id: string | null;
  work_minutes: number;
  break_paid_minutes: number;
  break_unpaid_minutes: number;
  travel_minutes: number;
  pending: boolean;
}

export interface ClockResult {
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  event_id?: string;
  shift_id?: string;
  status?: ShiftStatus;
  event_time?: string;
  validation_status?: ValidationStatus;
  distance_m?: number;
  radius_m?: number;
  site_name?: string;
  accuracy_m?: number;
  max_accuracy_m?: number;
}

export interface DashboardStats {
  total_employees: number;
  working: number;
  on_break: number;
  traveling: number;
  outside_area: number;
  not_clocked_in: number;
  late: number;
  hours_today: number;
  active_sites: number;
  sites_in_use: number;
  pending_corrections: number;
  pending_events: number;
  unread_alerts: number;
  server_time: string;
}
