import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import type { AuthenticatedUserContext } from '@/types/database.types';

type AdminDashboardData = {
  teams: Array<{ id: string; code: string; name: string; is_active: boolean }>;
  profiles: Array<{ id: string; full_name: string; email: string }>;
  leads: Array<{
    id: string;
    full_name: string;
    team_id: string;
    lead_temperature: string;
    pipeline_stage: string;
  }>;
  units: Array<{ id: string; unit_code: string }>;
  bookings: Array<{
    id: string;
    reference_number: string;
    lead_id: string;
    unit_id: string;
    current_sales_id: string;
    team_id: string;
    booking_fee_amount: number | string;
    status: string;
    expires_at: string;
  }>;
  pendingPayments: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    paid_amount: number | string;
    payment_channel: string;
    submitted_at: string;
    verification_status: string;
  }>;
  pendingKprDocs: Array<{
    id: string;
    kpr_application_id: string;
    document_name: string;
    status: string;
    uploaded_at: string | null;
    updated_at: string;
  }>;
  kprApps: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    bank_name: string;
    current_stage: string;
  }>;
  pendingRefunds: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    refund_amount: number | string;
    refund_method: string;
    status: string;
    notes: string | null;
    created_at: string;
  }>;
  deals: Array<{
    id: string;
    team_id: string;
    sales_outcome_status: string;
    final_deal_value: number | string | null;
  }>;
};

type SupervisorDashboardData = {
  memberships: Array<{ profile_id: string; membership_role: string; is_active: boolean }>;
  profiles: Array<{ id: string; full_name: string; email: string; system_role: string }>;
  staffDirectory: Array<{ profile_id: string; full_name: string; system_role: string }>;
  leads: Array<{
    id: string;
    full_name: string;
    assigned_sales_id: string;
    lead_temperature: string;
    pipeline_stage: string;
  }>;
  units: Array<{ id: string; unit_code: string; project_id: string }>;
  projects: Array<{ id: string; code: string; name: string }>;
  priceHistories: Array<{
    id: string;
    unit_id: string;
    old_price: number | string;
    new_price: number | string;
    reason: string;
    changed_by: string;
    changed_at: string;
  }>;
  siteVisits: Array<{ id: string; sales_id: string; status: string }>;
  bookings: Array<{
    id: string;
    reference_number: string;
    lead_id: string;
    unit_id: string;
    current_sales_id: string;
    status: string;
  }>;
  tasks: Array<{ id: string; assigned_sales_id: string; status: string }>;
  pendingPayments: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    submitted_by_sales_id: string;
    paid_amount: number | string;
    submitted_at: string;
    verification_status: string;
  }>;
  kprApps: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    current_sales_id: string;
    bank_name: string;
    current_stage: string;
    application_status: string;
  }>;
  kprDocs: Array<{ id: string; kpr_application_id: string; document_name: string; status: string }>;
  schedules: Array<{
    id: string;
    booking_id: string;
    title: string;
    schedule_type: string;
    due_date: string;
    remaining_amount: number | string;
    status: string;
  }>;
};

type SalesDashboardData = {
  leads: Array<{
    id: string;
    full_name: string;
    phone: string;
    lead_temperature: string;
    pipeline_stage: string;
    budget_amount: number | string;
    preferred_project_id: string | null;
  }>;
  projects: Array<{ id: string; code: string; name: string }>;
  units: Array<{ id: string; unit_code: string; project_id: string }>;
  priceHistories: SupervisorDashboardData['priceHistories'];
  staffDirectory: Array<{ profile_id: string; full_name: string }>;
  tasks: Array<{
    id: string;
    lead_id: string;
    related_schedule_id: string | null;
    related_kpr_application_id: string | null;
    title: string;
    description: string | null;
    due_at: string;
    priority: string;
    source_type: string;
    status: string;
  }>;
  siteVisits: Array<{
    id: string;
    lead_id: string;
    project_id: string;
    unit_id: string | null;
    scheduled_at: string;
    status: string;
    preparation_notes: string | null;
  }>;
  bookings: Array<{
    id: string;
    reference_number: string;
    lead_id: string;
    unit_id: string;
    booking_fee_amount: number | string;
    status: string;
    expires_at: string;
  }>;
  schedules: Array<{ id: string; title: string }>;
  kprApps: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    bank_name: string;
    current_stage: string;
    application_status: string;
  }>;
  kprDocs: Array<{ id: string; kpr_application_id: string; status: string }>;
  payments: Array<{
    id: string;
    reference_number: string;
    booking_id: string;
    paid_amount: number | string;
    verification_status: string;
    verification_notes: string | null;
    submitted_at: string;
  }>;
};

export const DashboardService = {
  async getAdminData(actor: AuthenticatedUserContext): Promise<AdminDashboardData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [teams, profiles, leads, units, bookings, pendingPayments, pendingKprDocs, kprApps, pendingRefunds, deals] = await Promise.all([
          db.query<AdminDashboardData['teams'][number]>(`SELECT id, code, name, is_active FROM public.teams ORDER BY code`),
          db.query<AdminDashboardData['profiles'][number]>(`SELECT id, full_name, email FROM public.profiles`),
          db.query<AdminDashboardData['leads'][number]>(`SELECT id, full_name, team_id, lead_temperature, pipeline_stage FROM public.leads`),
          db.query<AdminDashboardData['units'][number]>(`SELECT id, unit_code FROM public.units`),
          db.query<AdminDashboardData['bookings'][number]>(`SELECT id, reference_number, lead_id, unit_id, current_sales_id, team_id, booking_fee_amount, status, expires_at FROM public.bookings ORDER BY booked_at DESC`),
          db.query<AdminDashboardData['pendingPayments'][number]>(`SELECT id, reference_number, booking_id, paid_amount, payment_channel, submitted_at, verification_status FROM public.payment_records WHERE verification_status = 'PENDING_VERIFICATION' ORDER BY submitted_at ASC`),
          db.query<AdminDashboardData['pendingKprDocs'][number]>(`SELECT id, kpr_application_id, document_name, status, uploaded_at, updated_at FROM public.kpr_documents WHERE status IN ('UPLOADED', 'REVISION_REQUIRED') ORDER BY updated_at DESC`),
          db.query<AdminDashboardData['kprApps'][number]>(`SELECT id, reference_number, booking_id, bank_name, current_stage FROM public.kpr_applications`),
          db.query<AdminDashboardData['pendingRefunds'][number]>(`SELECT id, reference_number, booking_id, refund_amount, refund_method, status, notes, created_at FROM public.refund_transactions WHERE status = 'PENDING_REFUND' ORDER BY created_at DESC`),
          db.query<AdminDashboardData['deals'][number]>(`SELECT id, team_id, sales_outcome_status, final_deal_value FROM public.deals`),
        ]);
        return { teams: teams.rows, profiles: profiles.rows, leads: leads.rows, units: units.rows, bookings: bookings.rows, pendingPayments: pendingPayments.rows, pendingKprDocs: pendingKprDocs.rows, kprApps: kprApps.rows, pendingRefunds: pendingRefunds.rows, deals: deals.rows };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async getSupervisorData(actor: AuthenticatedUserContext): Promise<SupervisorDashboardData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const teamValues = actor.activeTeamId ? [actor.activeTeamId] : [];
        const [memberships, profiles, staffDirectory, leads, units, projects, priceHistories, siteVisits, bookings, tasks, pendingPayments, kprApps, kprDocs, schedules] = await Promise.all([
          actor.activeTeamId
            ? db.query<SupervisorDashboardData['memberships'][number]>(`SELECT profile_id, membership_role, is_active FROM public.team_memberships WHERE team_id = $1 AND is_active = true`, teamValues)
            : Promise.resolve({ rows: [], rowCount: 0 }),
          db.query<SupervisorDashboardData['profiles'][number]>(`SELECT id, full_name, email, system_role FROM public.profiles`),
          db.query<SupervisorDashboardData['staffDirectory'][number]>(`SELECT profile_id, full_name, system_role FROM public.v_staff_directory`),
          db.query<SupervisorDashboardData['leads'][number]>(`SELECT id, full_name, assigned_sales_id, lead_temperature, pipeline_stage FROM public.leads`),
          db.query<SupervisorDashboardData['units'][number]>(`SELECT id, unit_code, project_id FROM public.units`),
          db.query<SupervisorDashboardData['projects'][number]>(`SELECT id, code, name FROM public.property_projects`),
          db.query<SupervisorDashboardData['priceHistories'][number]>(`SELECT id, unit_id, old_price, new_price, reason, changed_by, changed_at FROM public.unit_price_histories ORDER BY changed_at DESC LIMIT 5`),
          db.query<SupervisorDashboardData['siteVisits'][number]>(`SELECT id, sales_id, status FROM public.site_visits`),
          db.query<SupervisorDashboardData['bookings'][number]>(`SELECT id, reference_number, lead_id, unit_id, current_sales_id, status FROM public.bookings`),
          db.query<SupervisorDashboardData['tasks'][number]>(`SELECT id, assigned_sales_id, status FROM public.follow_up_tasks`),
          db.query<SupervisorDashboardData['pendingPayments'][number]>(`SELECT id, reference_number, booking_id, submitted_by_sales_id, paid_amount, submitted_at, verification_status FROM public.payment_records WHERE verification_status = 'PENDING_VERIFICATION' ORDER BY submitted_at ASC`),
          db.query<SupervisorDashboardData['kprApps'][number]>(`SELECT id, reference_number, booking_id, current_sales_id, bank_name, current_stage, application_status FROM public.kpr_applications`),
          db.query<SupervisorDashboardData['kprDocs'][number]>(`SELECT id, kpr_application_id, document_name, status FROM public.kpr_documents`),
          db.query<SupervisorDashboardData['schedules'][number]>(`SELECT id, booking_id, title, schedule_type, due_date, remaining_amount, status FROM public.payment_schedules WHERE status IN ('OVERDUE', 'PARTIALLY_PAID')`),
        ]);
        return { memberships: memberships.rows, profiles: profiles.rows, staffDirectory: staffDirectory.rows, leads: leads.rows, units: units.rows, projects: projects.rows, priceHistories: priceHistories.rows, siteVisits: siteVisits.rows, bookings: bookings.rows, tasks: tasks.rows, pendingPayments: pendingPayments.rows, kprApps: kprApps.rows, kprDocs: kprDocs.rows, schedules: schedules.rows };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async getSalesData(actor: AuthenticatedUserContext): Promise<SalesDashboardData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [leads, projects, units, priceHistories, staffDirectory, tasks, siteVisits, bookings, schedules, kprApps, kprDocs, payments] = await Promise.all([
          db.query<SalesDashboardData['leads'][number]>(`SELECT id, full_name, phone, lead_temperature, pipeline_stage, budget_amount, preferred_project_id FROM public.leads WHERE assigned_sales_id = $1`, [actor.userId]),
          db.query<SalesDashboardData['projects'][number]>(`SELECT id, code, name FROM public.property_projects`),
          db.query<SalesDashboardData['units'][number]>(`SELECT id, unit_code, project_id FROM public.units`),
          db.query<SalesDashboardData['priceHistories'][number]>(`SELECT id, unit_id, old_price, new_price, reason, changed_by, changed_at FROM public.unit_price_histories ORDER BY changed_at DESC LIMIT 5`),
          db.query<SalesDashboardData['staffDirectory'][number]>(`SELECT profile_id, full_name FROM public.v_staff_directory`),
          db.query<SalesDashboardData['tasks'][number]>(`SELECT id, lead_id, related_schedule_id, related_kpr_application_id, title, description, due_at, priority, source_type, status FROM public.follow_up_tasks WHERE assigned_sales_id = $1 AND status IN ('OVERDUE', 'PENDING') ORDER BY due_at ASC`, [actor.userId]),
          db.query<SalesDashboardData['siteVisits'][number]>(`SELECT id, lead_id, project_id, unit_id, scheduled_at, status, preparation_notes FROM public.site_visits WHERE sales_id = $1 ORDER BY scheduled_at ASC LIMIT 8`, [actor.userId]),
          db.query<SalesDashboardData['bookings'][number]>(`SELECT id, reference_number, lead_id, unit_id, booking_fee_amount, status, expires_at FROM public.bookings WHERE current_sales_id = $1`, [actor.userId]),
          db.query<SalesDashboardData['schedules'][number]>(`SELECT id, title FROM public.payment_schedules`),
          db.query<SalesDashboardData['kprApps'][number]>(`SELECT id, reference_number, booking_id, bank_name, current_stage, application_status FROM public.kpr_applications WHERE current_sales_id = $1`, [actor.userId]),
          db.query<SalesDashboardData['kprDocs'][number]>(`SELECT id, kpr_application_id, status FROM public.kpr_documents`),
          db.query<SalesDashboardData['payments'][number]>(`SELECT id, reference_number, booking_id, paid_amount, verification_status, verification_notes, submitted_at FROM public.payment_records WHERE submitted_by_sales_id = $1 ORDER BY submitted_at DESC`, [actor.userId]),
        ]);
        return { leads: leads.rows, projects: projects.rows, units: units.rows, priceHistories: priceHistories.rows, staffDirectory: staffDirectory.rows, tasks: tasks.rows, siteVisits: siteVisits.rows, bookings: bookings.rows, schedules: schedules.rows, kprApps: kprApps.rows, kprDocs: kprDocs.rows, payments: payments.rows };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },
};

export type { AdminDashboardData, SupervisorDashboardData, SalesDashboardData };
