// 对齐 supabase/migrations/001 至 017。仅描述 public 架构，实际读写权限由 RLS 和列授权限定。
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      care_claims: {
        Row: {
          household_id: string; template_id: string; task_date: string; template_revision: string;
          claim_id: string; claimed_by: string; expires_at: string;
        };
        Insert: {
          household_id: string; template_id: string; task_date: string; template_revision: string;
          claim_id?: string; claimed_by: string; expires_at: string;
        };
        Update: Partial<Database["public"]["Tables"]["care_claims"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "care_claims_household_id_fkey"; columns: ["household_id"]; isOneToOne: false;
            referencedRelation: "households"; referencedColumns: ["id"] },
          { foreignKeyName: "care_claims_template_id_fkey"; columns: ["template_id"]; isOneToOne: false;
            referencedRelation: "care_templates"; referencedColumns: ["id"] },
          { foreignKeyName: "care_claims_member_fk"; columns: ["household_id", "claimed_by"]; isOneToOne: false;
            referencedRelation: "household_members"; referencedColumns: ["household_id", "user_id"] },
        ];
      };
      care_logs: {
        Row: {
          measurement: "weight" | null;
          request_id: string | null;
          logged_at: string | null;
          on_demand: boolean;
          template_title: string | null;
          record_type: "boolean" | "number" | "text" | null;
          unit_label: string | null;
          habitat_name: string | null;
          voided_at: string | null;
          superseded_by: string | null;
          id: string;
          household_id: string | null;
          pet_unit_id: string | null;
          habitat_snapshot_id: string | null;
          template_id: string | null;
          task_date: string;
          value_text: string | null;
          value_number: number | null;
          executor_user_id: string | null;
          executor_name: string;
          handover_grant_id: string | null;
          created_at: string | null;
        };
        Insert: {
          measurement?: "weight" | null;
          request_id?: string | null;
          logged_at?: string | null;
          on_demand?: boolean;
          template_title?: string | null;
          record_type?: "boolean" | "number" | "text" | null;
          unit_label?: string | null;
          habitat_name?: string | null;
          voided_at?: string | null;
          superseded_by?: string | null;
          id?: string;
          household_id?: string | null;
          pet_unit_id?: string | null;
          habitat_snapshot_id?: string | null;
          template_id?: string | null;
          task_date?: string;
          value_text?: string | null;
          value_number?: number | null;
          executor_user_id?: string | null;
          executor_name: string;
          handover_grant_id?: string | null;
          created_at?: string | null;
        };
        Update: {
          measurement?: "weight" | null;
          request_id?: string | null;
          logged_at?: string | null;
          on_demand?: boolean;
          template_title?: string | null;
          record_type?: "boolean" | "number" | "text" | null;
          unit_label?: string | null;
          habitat_name?: string | null;
          voided_at?: string | null;
          superseded_by?: string | null;
          id?: string;
          household_id?: string | null;
          pet_unit_id?: string | null;
          habitat_snapshot_id?: string | null;
          template_id?: string | null;
          task_date?: string;
          value_text?: string | null;
          value_number?: number | null;
          executor_user_id?: string | null;
          executor_name?: string;
          handover_grant_id?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "care_logs_habitat_snapshot_id_fkey";
            columns: ["habitat_snapshot_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "care_logs_handover_grant_id_fkey";
            columns: ["handover_grant_id"];
            isOneToOne: false;
            referencedRelation: "handover_grants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "care_logs_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "care_logs_pet_unit_id_fkey";
            columns: ["pet_unit_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "care_logs_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "care_templates";
            referencedColumns: ["id"];
          },
        ];
      };
      care_templates: {
        Row: {
          tracks_weight: boolean;
          weekday: number | null;
          planned_time: string | null;
          revision: string;
          id: string;
          household_id: string | null;
          pet_unit_id: string | null;
          title: string;
          field_type: "boolean" | "number" | "text" | null;
          unit_label: string | null;
          schedule_cron: string | null;
          is_active: boolean | null;
          created_at: string | null;
        };
        Insert: {
          tracks_weight?: boolean;
          weekday?: number | null;
          planned_time?: string | null;
          revision?: string;
          id?: string;
          household_id?: string | null;
          pet_unit_id?: string | null;
          title: string;
          field_type?: "boolean" | "number" | "text" | null;
          unit_label?: string | null;
          schedule_cron?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Update: {
          tracks_weight?: boolean;
          weekday?: number | null;
          planned_time?: string | null;
          revision?: string;
          id?: string;
          household_id?: string | null;
          pet_unit_id?: string | null;
          title?: string;
          field_type?: "boolean" | "number" | "text" | null;
          unit_label?: string | null;
          schedule_cron?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "care_templates_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "care_templates_pet_unit_id_fkey";
            columns: ["pet_unit_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
        ];
      };
      handover_grants: {
        Row: {
          pet_unit_id: string | null;
          pet_name: string | null;
          species: string | null;
          unit_type: "individual" | "group" | "habitat" | null;
          instructions: string | null;
          template_titles: string[] | null;
          template_revisions: string[] | null;
          claimed_at: string | null;
          browser_digest: string | null;
          id: string;
          household_id: string | null;
          token: string;
          caregiver_name: string;
          allowed_template_ids: string[];
          expires_at: string;
          revoked_at: string | null;
          created_at: string | null;
        };
        Insert: {
          pet_unit_id?: string | null;
          pet_name?: string | null;
          species?: string | null;
          unit_type?: "individual" | "group" | "habitat" | null;
          instructions?: string | null;
          template_titles?: string[] | null;
          template_revisions?: string[] | null;
          claimed_at?: string | null;
          browser_digest?: string | null;
          id?: string;
          household_id?: string | null;
          token: string;
          caregiver_name: string;
          allowed_template_ids: string[];
          expires_at: string;
          revoked_at?: string | null;
          created_at?: string | null;
        };
        Update: {
          pet_unit_id?: string | null;
          pet_name?: string | null;
          species?: string | null;
          unit_type?: "individual" | "group" | "habitat" | null;
          instructions?: string | null;
          template_titles?: string[] | null;
          template_revisions?: string[] | null;
          claimed_at?: string | null;
          browser_digest?: string | null;
          id?: string;
          household_id?: string | null;
          token?: string;
          caregiver_name?: string;
          allowed_template_ids?: string[];
          expires_at?: string;
          revoked_at?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "handover_grants_pet_unit_id_fkey";
            columns: ["pet_unit_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handover_grants_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
        ];
      };
      household_members: {
        Row: {
          display_name: string | null;
          household_id: string;
          user_id: string;
          role: "owner" | "member" | null;
          joined_at: string | null;
        };
        Insert: {
          display_name?: string | null;
          household_id: string;
          user_id: string;
          role?: "owner" | "member" | null;
          joined_at?: string | null;
        };
        Update: {
          display_name?: string | null;
          household_id?: string;
          user_id?: string;
          role?: "owner" | "member" | null;
          joined_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "household_members_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
        ];
      };
      household_supplies: {
        Row: {
          id: string; household_id: string; name: string; spec: string;
          need_on: string | null; claimed_by: string | null; bought_on: string | null;
          bought_by: string | null; price_fen: number | null; remind_days: number | null;
          revision: string; created_at: string;
        };
        Insert: {
          id?: string; household_id: string; name: string; spec?: string;
          need_on?: string | null; claimed_by?: string | null; bought_on?: string | null;
          bought_by?: string | null; price_fen?: number | null; remind_days?: number | null;
          revision?: string; created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["household_supplies"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "household_supplies_household_id_fkey"; columns: ["household_id"]; isOneToOne: false;
            referencedRelation: "households"; referencedColumns: ["id"] },
          { foreignKeyName: "supplies_claim_fk"; columns: ["household_id", "claimed_by"]; isOneToOne: false;
            referencedRelation: "household_members"; referencedColumns: ["household_id", "user_id"] },
          { foreignKeyName: "supplies_buyer_fk"; columns: ["household_id", "bought_by"]; isOneToOne: false;
            referencedRelation: "household_members"; referencedColumns: ["household_id", "user_id"] },
        ];
      };
      households: {
        Row: {
          id: string;
          name: string;
          source_channel: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          source_channel?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          source_channel?: string | null;
          created_at?: string | null;
        };
        Relationships: [];
      };
      pet_friendships: {
        Row: {
          pet_a_id: string;
          pet_b_id: string;
          first_met_walk_id: string | null;
          created_at: string | null;
        };
        Insert: {
          pet_a_id: string;
          pet_b_id: string;
          first_met_walk_id?: string | null;
          created_at?: string | null;
        };
        Update: {
          pet_a_id?: string;
          pet_b_id?: string;
          first_met_walk_id?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pet_friendships_first_met_walk_id_fkey";
            columns: ["first_met_walk_id"];
            isOneToOne: false;
            referencedRelation: "walk_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pet_friendships_pet_a_id_fkey";
            columns: ["pet_a_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pet_friendships_pet_b_id_fkey";
            columns: ["pet_b_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
        ];
      };
      pet_units: {
        Row: {
          revision: string;
          birth_date: string | null;
          estimated_birth: boolean;
          sex: "male" | "female" | null;
          neutered: boolean | null;
          arrived_on: string | null;
          group_size: number | null;
          id: string;
          household_id: string | null;
          unit_type: "individual" | "group" | "habitat";
          name: string;
          species: string;
          breed: string | null;
          avatar_url: string | null;
          current_habitat_id: string | null;
          public_bio: Json;
          private_medical_notes: string | null;
          created_at: string | null;
        };
        Insert: {
          revision?: string;
          birth_date?: string | null;
          estimated_birth?: boolean;
          sex?: "male" | "female" | null;
          neutered?: boolean | null;
          arrived_on?: string | null;
          group_size?: number | null;
          id?: string;
          household_id?: string | null;
          unit_type: "individual" | "group" | "habitat";
          name: string;
          species: string;
          breed?: string | null;
          avatar_url?: string | null;
          current_habitat_id?: string | null;
          public_bio?: Json;
          private_medical_notes?: string | null;
          created_at?: string | null;
        };
        Update: {
          revision?: string;
          birth_date?: string | null;
          estimated_birth?: boolean;
          sex?: "male" | "female" | null;
          neutered?: boolean | null;
          arrived_on?: string | null;
          group_size?: number | null;
          id?: string;
          household_id?: string | null;
          unit_type?: "individual" | "group" | "habitat";
          name?: string;
          species?: string;
          breed?: string | null;
          avatar_url?: string | null;
          current_habitat_id?: string | null;
          public_bio?: Json;
          private_medical_notes?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pet_units_current_habitat_id_fkey";
            columns: ["current_habitat_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pet_units_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
        ];
      };
      unit_transfers: {
        Row: {
          id: string;
          pet_unit_id: string | null;
          from_habitat_id: string | null;
          to_habitat_id: string | null;
          note: string | null;
          transferred_at: string | null;
        };
        Insert: {
          id?: string;
          pet_unit_id?: string | null;
          from_habitat_id?: string | null;
          to_habitat_id?: string | null;
          note?: string | null;
          transferred_at?: string | null;
        };
        Update: {
          id?: string;
          pet_unit_id?: string | null;
          from_habitat_id?: string | null;
          to_habitat_id?: string | null;
          note?: string | null;
          transferred_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "unit_transfers_from_habitat_id_fkey";
            columns: ["from_habitat_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "unit_transfers_pet_unit_id_fkey";
            columns: ["pet_unit_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "unit_transfers_to_habitat_id_fkey";
            columns: ["to_habitat_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
        ];
      };
      walk_events: {
        Row: {
          id: string;
          host_household_id: string | null;
          host_pet_id: string | null;
          zone_name: string;
          time_slot: string;
          play_style: string | null;
          visibility_mode: "public" | "fuzzy" | "friends" | "stealth" | null;
          is_team_organized: boolean | null;
          status: "open" | "matched" | "completed" | "cancelled" | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          host_household_id?: string | null;
          host_pet_id?: string | null;
          zone_name: string;
          time_slot: string;
          play_style?: string | null;
          visibility_mode?: "public" | "fuzzy" | "friends" | "stealth" | null;
          is_team_organized?: boolean | null;
          status?: "open" | "matched" | "completed" | "cancelled" | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          host_household_id?: string | null;
          host_pet_id?: string | null;
          zone_name?: string;
          time_slot?: string;
          play_style?: string | null;
          visibility_mode?: "public" | "fuzzy" | "friends" | "stealth" | null;
          is_team_organized?: boolean | null;
          status?: "open" | "matched" | "completed" | "cancelled" | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "walk_events_host_household_id_fkey";
            columns: ["host_household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "walk_events_host_pet_id_fkey";
            columns: ["host_pet_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
        ];
      };
      walk_participants: {
        Row: {
          id: string;
          walk_event_id: string | null;
          guest_household_id: string | null;
          guest_pet_id: string | null;
          status: "invited" | "accepted" | "declined" | "attended" | null;
          responded_at: string | null;
          checked_in_at: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          walk_event_id?: string | null;
          guest_household_id?: string | null;
          guest_pet_id?: string | null;
          status?: "invited" | "accepted" | "declined" | "attended" | null;
          responded_at?: string | null;
          checked_in_at?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          walk_event_id?: string | null;
          guest_household_id?: string | null;
          guest_pet_id?: string | null;
          status?: "invited" | "accepted" | "declined" | "attended" | null;
          responded_at?: string | null;
          checked_in_at?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "walk_participants_guest_household_id_fkey";
            columns: ["guest_household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "walk_participants_guest_pet_id_fkey";
            columns: ["guest_pet_id"];
            isOneToOne: false;
            referencedRelation: "pet_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "walk_participants_walk_event_id_fkey";
            columns: ["walk_event_id"];
            isOneToOne: false;
            referencedRelation: "walk_events";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      public_pet_cards: {
        Row: Pick<
          Database["public"]["Tables"]["pet_units"]["Row"],
          "id" | "household_id" | "unit_type" | "name" | "species" | "avatar_url" | "public_bio"
        >;
        Relationships: [];
      };
    };
    Functions: {
      handover_today: {
        Args: { p_home: string; p_grant: string };
        Returns: {
          as_of: string; pet_name: string | null; caregiver_name: string; expires_at: string;
          claimed_at: string | null; revoked_at: string | null; changed: string[];
          recent_title: string | null; recent_at: string | null; recent_extra: boolean | null;
          recent_amount: number | null; recent_unit: string | null; plans: Json;
        }[];
      };
      change_care_claim: {
        Args: {
          p_home: string; p_template: string; p_revision: string; p_day: string;
          p_action: "claim" | "release"; p_previous?: string | null;
        };
        Returns: string;
      };
      change_supply: {
        Args: {
          p_home: string;
          p_action: "add" | "stock" | "edit" | "claim" | "release" | "buy" | "request" | "remind" | "remove";
          p_id?: string | null; p_revision?: string | null; p_name?: string | null; p_spec?: string | null;
          p_price_fen?: number | null; p_days?: number | null;
        };
        Returns: string;
      };
      pet_history_page: {
        Args: { p_home: string; p_pet: string; p_cursor?: string | null; p_kind?: "log" | "move" | null;
          p_newer?: boolean; p_moves_only?: boolean };
        Returns: { kind: "log" | "move"; entry_id: string; corrected: boolean }[];
      };
      pet_trend_points: {
        Args: { p_home: string; p_pet: string; p_days?: 0 | 30 | 90 };
        Returns: {
          id: string; template_id: string | null; task_date: string; created_at: string | null;
          logged_at: string | null; measurement: "weight" | null; unit_label: string | null;
          value_number: number; on_demand: boolean; record_type: "boolean" | "number" | "text" | null;
          template_title: string | null; series_count: number;
        }[];
      };
      issue_handover: {
        Args: {
          p_home: string; p_pet: string; p_pet_name: string; p_species: string; p_caregiver: string;
          p_until: string; p_tasks: string[]; p_versions: string[]; p_instructions: string | null;
        };
        Returns: string;
      };
      revoke_handover: {
        Args: { p_home: string; p_grant: string };
        Returns: undefined;
      };
      void_handover_log: {
        Args: { p_home: string; p_grant: string; p_log: string };
        Returns: undefined;
      };
      handover_session: {
        Args: {
          p_digest: string; p_browser: string; p_action: string; p_task?: string; p_request?: string;
          p_day?: string; p_value?: string | null;
        };
        Returns: Json;
      };
      pet_reminder_device: {
        Args: {
          p_user: string; p_session: string; p_home: string; p_action: string;
          p_endpoint?: string; p_p256dh?: string; p_auth?: string; p_start?: string; p_end?: string;
        };
        Returns: Json;
      };
      claim_pet_reminders: {
        Args: Record<never, never>;
        Returns: { device: string; endpoint: string; p256dh: string; auth_secret: string; slot: string }[];
      };
      finish_pet_reminder: {
        Args: { p_device: string; p_slot: string; p_gone: boolean };
        Returns: undefined;
      };
      export_pet_data: {
        Args: Record<never, never>;
        Returns: Json;
      };
      close_pet_account: {
        Args: { p_user: string; p_home: string | null; p_effect: string; p_successor: string | null };
        Returns: undefined;
      };
      start_first_pet: {
        Args: { p_home: string; p_kind: string; p_species: string; p_name: string; p_tasks: Json };
        Returns: string;
      };
      create_pet_profile: {
        Args: { p_home: string; p_profile: Json; p_weight?: number | null; p_weight_unit?: string | null };
        Returns: string;
      };
      create_pet_once: {
        Args: { p_home: string; p_request: string; p_profile: Json; p_weight?: number | null; p_weight_unit?: string | null };
        Returns: string;
      };
      create_care_templates: {
        Args: { p_home: string; p_request: string; p_pet: string; p_tasks: Json; p_presets: boolean };
        Returns: string;
      };
      save_weight: {
        Args: {
          p_home: string; p_pet: string; p_request: string; p_value: number | null; p_unit: string | null;
          p_at?: string | null; p_original?: string | null; p_undo?: boolean;
        };
        Returns: string;
      };
      save_care: {
        Args: {
          p_home: string;
          p_pet: string;
          p_template: string;
          p_revision: string;
          p_day: string;
          p_request: string;
          p_value?: string | null;
          p_occurred?: string | null;
          p_original?: string | null;
          p_undo?: boolean;
        };
        Returns: string;
      };
      family_invitation: {
        Args: { p_home: string; p_action?: string; p_expected?: string | null };
        Returns: { invite_id: string; expires_at: string; code: string | null }[];
      };
      join_family: {
        Args: { p_code: string; p_confirm?: string | null; p_name?: string | null };
        Returns: { invite_id: string; family_name: string }[];
      };
      change_member: {
        Args: { p_home: string; p_member: string; p_action: string; p_name?: string | null };
        Returns: undefined;
      };
      create_household: {
        Args: { p_name: string; p_source_channel?: string };
        Returns: string;
      };
      transfer_pet_unit: {
        Args: {
          p_household_id: string;
          p_unit_id: string;
          p_expected_habitat_id: string | null;
          p_to_habitat_id: string | null;
          p_note?: string | null;
        };
        Returns: string;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

export type TableRow<Name extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][Name]["Row"];
export type PublicPetCard = Database["public"]["Views"]["public_pet_cards"]["Row"];
