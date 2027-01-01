// 자동 생성 — 손으로 고치지 말 것. 재생성: pnpm gen:types
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      activity_records: {
        Row: {
          concept: string | null;
          confirmed_at: string | null;
          course_name: string | null;
          created_at: string;
          entry_kind: string | null;
          grade_label: string | null;
          id: string;
          limitation: string | null;
          method: string | null;
          numbers: Json | null;
          parent_record_id: string | null;
          profile_id: string;
          record_status: string | null;
          reflection: string | null;
          result: string | null;
          semester: number | null;
          source_program: string;
          source_ref_id: string | null;
          sources: Json | null;
          status: string;
          subject: string | null;
          subject_group: string | null;
          submitted_at: string | null;
          summary: string | null;
          topic: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          concept?: string | null;
          confirmed_at?: string | null;
          course_name?: string | null;
          created_at?: string;
          entry_kind?: string | null;
          grade_label?: string | null;
          id?: string;
          limitation?: string | null;
          method?: string | null;
          numbers?: Json | null;
          parent_record_id?: string | null;
          profile_id: string;
          record_status?: string | null;
          reflection?: string | null;
          result?: string | null;
          semester?: number | null;
          source_program: string;
          source_ref_id?: string | null;
          sources?: Json | null;
          status: string;
          subject?: string | null;
          subject_group?: string | null;
          submitted_at?: string | null;
          summary?: string | null;
          topic?: string | null;
          updated_at?: string;
        };
        Update: {
          concept?: string | null;
          confirmed_at?: string | null;
          course_name?: string | null;
          created_at?: string;
          entry_kind?: string | null;
          grade_label?: string | null;
          id?: string;
          limitation?: string | null;
          method?: string | null;
          numbers?: Json | null;
          parent_record_id?: string | null;
          profile_id?: string;
          record_status?: string | null;
          reflection?: string | null;
          result?: string | null;
          semester?: number | null;
          source_program?: string;
          source_ref_id?: string | null;
          sources?: Json | null;
          status?: string;
          subject?: string | null;
          subject_group?: string | null;
          submitted_at?: string | null;
          summary?: string | null;
          topic?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activity_records_parent_record_id_fkey";
            columns: ["parent_record_id"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activity_records_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_access_logs: {
        Row: {
          action: string;
          actor_email: string | null;
          actor_kind: string | null;
          actor_login_id: string | null;
          created_at: string;
          id: string;
          meta: NonNullable<Json>;
          profile_id: string | null;
          proxy_session_id: string | null;
          reason: string | null;
          resource_key: string;
          row_count: number | null;
          target_id: string | null;
          teacher_id: string | null;
          tenant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_email?: string | null;
          actor_kind?: string | null;
          actor_login_id?: string | null;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          profile_id?: string | null;
          proxy_session_id?: string | null;
          reason?: string | null;
          resource_key: string;
          row_count?: number | null;
          target_id?: string | null;
          teacher_id?: string | null;
          tenant_id?: string | null;
        };
        Update: {
          action?: string;
          actor_email?: string | null;
          actor_kind?: string | null;
          actor_login_id?: string | null;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          profile_id?: string | null;
          proxy_session_id?: string | null;
          reason?: string | null;
          resource_key?: string;
          row_count?: number | null;
          target_id?: string | null;
          teacher_id?: string | null;
          tenant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "admin_access_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_access_logs_proxy_session_id_fkey";
            columns: ["proxy_session_id"];
            isOneToOne: false;
            referencedRelation: "proxy_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_access_logs_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_access_logs_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_member_permissions: {
        Row: {
          created_at: string;
          granted_by: string | null;
          level: string;
          profile_id: string;
          resource_key: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          level: string;
          profile_id: string;
          resource_key: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          level?: string;
          profile_id?: string;
          resource_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_member_permissions_granted_by_fkey";
            columns: ["granted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_member_permissions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "admin_member_directory";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "admin_member_permissions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "admin_members";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "admin_member_permissions_resource_key_fkey";
            columns: ["resource_key"];
            isOneToOne: false;
            referencedRelation: "admin_resources";
            referencedColumns: ["key"];
          },
        ];
      };
      admin_members: {
        Row: {
          activated_at: string | null;
          created_at: string;
          department: string | null;
          invited_at: string;
          invited_by: string | null;
          profile_id: string;
          role_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activated_at?: string | null;
          created_at?: string;
          department?: string | null;
          invited_at?: string;
          invited_by?: string | null;
          profile_id: string;
          role_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          activated_at?: string | null;
          created_at?: string;
          department?: string | null;
          invited_at?: string;
          invited_by?: string | null;
          profile_id?: string;
          role_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_members_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "admin_roles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_resources: {
        Row: {
          created_at: string;
          group_title: string;
          is_active: boolean;
          key: string;
          label: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_title: string;
          is_active?: boolean;
          key: string;
          label: string;
          sort_order?: number;
        };
        Update: {
          created_at?: string;
          group_title?: string;
          is_active?: boolean;
          key?: string;
          label?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      admin_role_permissions: {
        Row: {
          level: string;
          resource_key: string;
          role_id: string;
        };
        ComputedFields: never;
        Insert: {
          level: string;
          resource_key: string;
          role_id: string;
        };
        Update: {
          level?: string;
          resource_key?: string;
          role_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_role_permissions_resource_key_fkey";
            columns: ["resource_key"];
            isOneToOne: false;
            referencedRelation: "admin_resources";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "admin_role_permissions_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "admin_roles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_roles: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          is_super: boolean;
          is_system: boolean;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          is_super?: boolean;
          is_system?: boolean;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          is_super?: boolean;
          is_system?: boolean;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      admission_acceptance_rates: {
        Row: {
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          rate: number;
          sort_order: number | null;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          rate?: number;
          sort_order?: number | null;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          rate?: number;
          sort_order?: number | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      admission_case_logos: {
        Row: {
          created_at: string | null;
          display_height_rem: number | null;
          id: string;
          is_active: boolean | null;
          logo_url: string;
          name: string;
          opacity: number | null;
          row_no: number;
          sort_order: number | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          display_height_rem?: number | null;
          id?: string;
          is_active?: boolean | null;
          logo_url?: string;
          name: string;
          opacity?: number | null;
          row_no?: number;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          display_height_rem?: number | null;
          id?: string;
          is_active?: boolean | null;
          logo_url?: string;
          name?: string;
          opacity?: number | null;
          row_no?: number;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      admission_jungsi_results: {
        Row: {
          apply_group: string | null;
          created_at: string | null;
          department_key: string | null;
          department_name: string;
          department_short_name: string | null;
          expected_percentile: number | null;
          expected_score: number | null;
          id: number;
          past_70_1911: number | null;
          past_70_2011: number | null;
          past_70_2111: number | null;
          past_70_2211: number | null;
          past_70_2311: number | null;
          past_70_2411: number | null;
          past_accept_1911: number | null;
          past_accept_2011: number | null;
          past_accept_2111: number | null;
          past_accept_2211: number | null;
          past_accept_2311: number | null;
          past_accept_2411: number | null;
          proper_percentile: number | null;
          proper_score: number | null;
          quota: number | null;
          reach_percentile: number | null;
          reach_score: number | null;
          region_city: string | null;
          region_district: string | null;
          source_sheet: string | null;
          track: string | null;
          university_key: string | null;
          university_name: string;
          university_short_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          apply_group?: string | null;
          created_at?: string | null;
          department_key?: string | null;
          department_name: string;
          department_short_name?: string | null;
          expected_percentile?: number | null;
          expected_score?: number | null;
          id?: number;
          past_70_1911?: number | null;
          past_70_2011?: number | null;
          past_70_2111?: number | null;
          past_70_2211?: number | null;
          past_70_2311?: number | null;
          past_70_2411?: number | null;
          past_accept_1911?: number | null;
          past_accept_2011?: number | null;
          past_accept_2111?: number | null;
          past_accept_2211?: number | null;
          past_accept_2311?: number | null;
          past_accept_2411?: number | null;
          proper_percentile?: number | null;
          proper_score?: number | null;
          quota?: number | null;
          reach_percentile?: number | null;
          reach_score?: number | null;
          region_city?: string | null;
          region_district?: string | null;
          source_sheet?: string | null;
          track?: string | null;
          university_key?: string | null;
          university_name: string;
          university_short_name?: string | null;
        };
        Update: {
          apply_group?: string | null;
          created_at?: string | null;
          department_key?: string | null;
          department_name?: string;
          department_short_name?: string | null;
          expected_percentile?: number | null;
          expected_score?: number | null;
          id?: number;
          past_70_1911?: number | null;
          past_70_2011?: number | null;
          past_70_2111?: number | null;
          past_70_2211?: number | null;
          past_70_2311?: number | null;
          past_70_2411?: number | null;
          past_accept_1911?: number | null;
          past_accept_2011?: number | null;
          past_accept_2111?: number | null;
          past_accept_2211?: number | null;
          past_accept_2311?: number | null;
          past_accept_2411?: number | null;
          proper_percentile?: number | null;
          proper_score?: number | null;
          quota?: number | null;
          reach_percentile?: number | null;
          reach_score?: number | null;
          region_city?: string | null;
          region_district?: string | null;
          source_sheet?: string | null;
          track?: string | null;
          university_key?: string | null;
          university_name?: string;
          university_short_name?: string | null;
        };
        Relationships: [];
      };
      admission_posts: {
        Row: {
          attachments: NonNullable<Json>;
          category: string;
          content: string | null;
          content_json: Json | null;
          created_at: string;
          file_name: string | null;
          file_url: string | null;
          id: number;
          image_url: string | null;
          image_urls: NonNullable<Json>;
          is_active: boolean;
          is_pinned: boolean;
          show_on_home: boolean;
          sort_order: number;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attachments?: NonNullable<Json>;
          category: string;
          content?: string | null;
          content_json?: Json | null;
          created_at?: string;
          file_name?: string | null;
          file_url?: string | null;
          id?: number;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean;
          is_pinned?: boolean;
          show_on_home?: boolean;
          sort_order?: number;
          title: string;
          updated_at?: string;
        };
        Update: {
          attachments?: NonNullable<Json>;
          category?: string;
          content?: string | null;
          content_json?: Json | null;
          created_at?: string;
          file_name?: string | null;
          file_url?: string | null;
          id?: number;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean;
          is_pinned?: boolean;
          show_on_home?: boolean;
          sort_order?: number;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      admission_results: {
        Row: {
          admission_track: string;
          competition_rate: number | null;
          converted_score: number | null;
          created_at: string;
          department_key: string;
          department_name: string;
          grade_50: number | null;
          grade_70: number | null;
          grade_85: number | null;
          grade_90: number | null;
          grade_avg: number | null;
          grade_avg10: number | null;
          grade_first_avg: number | null;
          grade_min: number | null;
          grade_min10: number | null;
          id: number;
          is_active: boolean;
          main_track: string | null;
          note: string | null;
          percentile: number | null;
          quota: number | null;
          result_year: number;
          screening_category: string | null;
          source_row: number | null;
          source_sheet: string | null;
          subject_reflection: string | null;
          university_key: string;
          university_name: string;
          updated_at: string;
          variant_seq: number;
          waitlist_rank: string | null;
        };
        ComputedFields: never;
        Insert: {
          admission_track: string;
          competition_rate?: number | null;
          converted_score?: number | null;
          created_at?: string;
          department_key: string;
          department_name: string;
          grade_50?: number | null;
          grade_70?: number | null;
          grade_85?: number | null;
          grade_90?: number | null;
          grade_avg?: number | null;
          grade_avg10?: number | null;
          grade_first_avg?: number | null;
          grade_min?: number | null;
          grade_min10?: number | null;
          id?: number;
          is_active?: boolean;
          main_track?: string | null;
          note?: string | null;
          percentile?: number | null;
          quota?: number | null;
          result_year: number;
          screening_category?: string | null;
          source_row?: number | null;
          source_sheet?: string | null;
          subject_reflection?: string | null;
          university_key: string;
          university_name: string;
          updated_at?: string;
          variant_seq?: number;
          waitlist_rank?: string | null;
        };
        Update: {
          admission_track?: string;
          competition_rate?: number | null;
          converted_score?: number | null;
          created_at?: string;
          department_key?: string;
          department_name?: string;
          grade_50?: number | null;
          grade_70?: number | null;
          grade_85?: number | null;
          grade_90?: number | null;
          grade_avg?: number | null;
          grade_avg10?: number | null;
          grade_first_avg?: number | null;
          grade_min?: number | null;
          grade_min10?: number | null;
          id?: number;
          is_active?: boolean;
          main_track?: string | null;
          note?: string | null;
          percentile?: number | null;
          quota?: number | null;
          result_year?: number;
          screening_category?: string | null;
          source_row?: number | null;
          source_sheet?: string | null;
          subject_reflection?: string | null;
          university_key?: string;
          university_name?: string;
          updated_at?: string;
          variant_seq?: number;
          waitlist_rank?: string | null;
        };
        Relationships: [];
      };
      admission_susi_results: {
        Row: {
          admission_type: string | null;
          competition_rate: number | null;
          converted_50: number | null;
          converted_70: number | null;
          converted_total: number | null;
          created_at: string | null;
          department_key: string | null;
          department_name: string;
          grade_50: number | null;
          grade_70: number | null;
          grade_85: number | null;
          grade_90: number | null;
          id: number;
          main_track: string | null;
          quota: number | null;
          source_sheet: string | null;
          subject_reflection: string | null;
          university_key: string | null;
          university_name: string;
          waitlist_rank: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          admission_type?: string | null;
          competition_rate?: number | null;
          converted_50?: number | null;
          converted_70?: number | null;
          converted_total?: number | null;
          created_at?: string | null;
          department_key?: string | null;
          department_name: string;
          grade_50?: number | null;
          grade_70?: number | null;
          grade_85?: number | null;
          grade_90?: number | null;
          id?: number;
          main_track?: string | null;
          quota?: number | null;
          source_sheet?: string | null;
          subject_reflection?: string | null;
          university_key?: string | null;
          university_name: string;
          waitlist_rank?: string | null;
          year: number;
        };
        Update: {
          admission_type?: string | null;
          competition_rate?: number | null;
          converted_50?: number | null;
          converted_70?: number | null;
          converted_total?: number | null;
          created_at?: string | null;
          department_key?: string | null;
          department_name?: string;
          grade_50?: number | null;
          grade_70?: number | null;
          grade_85?: number | null;
          grade_90?: number | null;
          id?: number;
          main_track?: string | null;
          quota?: number | null;
          source_sheet?: string | null;
          subject_reflection?: string | null;
          university_key?: string | null;
          university_name?: string;
          waitlist_rank?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      admission_universities: {
        Row: {
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          region: string;
          sort_order: number | null;
          special_group: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          region: string;
          sort_order?: number | null;
          special_group?: string | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          region?: string;
          sort_order?: number | null;
          special_group?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      admission_university_resources: {
        Row: {
          admission_year: number;
          campus: string | null;
          created_at: string;
          detail_status: string | null;
          exam_schedule: string | null;
          exam_schedule_html: string | null;
          exam_schedule_json: Json | null;
          id: string;
          is_active: boolean;
          jungsi_guideline_url: string | null;
          matched_hwp_name: string | null;
          matched_text_name: string | null;
          memo: string | null;
          minimum_requirements: string | null;
          minimum_requirements_html: string | null;
          minimum_requirements_json: Json | null;
          official_source_url: string | null;
          previous_year_changes: string | null;
          previous_year_changes_html: string | null;
          previous_year_changes_json: Json | null;
          recruitment_quota: string | null;
          recruitment_quota_json: Json | null;
          recruitment_result_html: string | null;
          region: string;
          school_record_method: string | null;
          school_record_method_html: string | null;
          school_record_method_json: Json | null;
          selection_method: string | null;
          selection_method_html: string | null;
          selection_method_json: Json | null;
          source_name: string;
          source_version: string;
          university_key: string;
          university_name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admission_year?: number;
          campus?: string | null;
          created_at?: string;
          detail_status?: string | null;
          exam_schedule?: string | null;
          exam_schedule_html?: string | null;
          exam_schedule_json?: Json | null;
          id?: string;
          is_active?: boolean;
          jungsi_guideline_url?: string | null;
          matched_hwp_name?: string | null;
          matched_text_name?: string | null;
          memo?: string | null;
          minimum_requirements?: string | null;
          minimum_requirements_html?: string | null;
          minimum_requirements_json?: Json | null;
          official_source_url?: string | null;
          previous_year_changes?: string | null;
          previous_year_changes_html?: string | null;
          previous_year_changes_json?: Json | null;
          recruitment_quota?: string | null;
          recruitment_quota_json?: Json | null;
          recruitment_result_html?: string | null;
          region: string;
          school_record_method?: string | null;
          school_record_method_html?: string | null;
          school_record_method_json?: Json | null;
          selection_method?: string | null;
          selection_method_html?: string | null;
          selection_method_json?: Json | null;
          source_name?: string;
          source_version?: string;
          university_key: string;
          university_name: string;
          updated_at?: string;
        };
        Update: {
          admission_year?: number;
          campus?: string | null;
          created_at?: string;
          detail_status?: string | null;
          exam_schedule?: string | null;
          exam_schedule_html?: string | null;
          exam_schedule_json?: Json | null;
          id?: string;
          is_active?: boolean;
          jungsi_guideline_url?: string | null;
          matched_hwp_name?: string | null;
          matched_text_name?: string | null;
          memo?: string | null;
          minimum_requirements?: string | null;
          minimum_requirements_html?: string | null;
          minimum_requirements_json?: Json | null;
          official_source_url?: string | null;
          previous_year_changes?: string | null;
          previous_year_changes_html?: string | null;
          previous_year_changes_json?: Json | null;
          recruitment_quota?: string | null;
          recruitment_quota_json?: Json | null;
          recruitment_result_html?: string | null;
          region?: string;
          school_record_method?: string | null;
          school_record_method_html?: string | null;
          school_record_method_json?: Json | null;
          selection_method?: string | null;
          selection_method_html?: string | null;
          selection_method_json?: Json | null;
          source_name?: string;
          source_version?: string;
          university_key?: string;
          university_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_model_calls: {
        Row: {
          attempt: number;
          cached_tokens: number | null;
          call_key: string | null;
          created_at: string;
          error_code: string | null;
          error_message: string | null;
          feature: string;
          finish_reason: string | null;
          id: string;
          input_chars: number | null;
          issue_codes: string[] | null;
          kind: string;
          latency_ms: number;
          model: string;
          output_chars: number | null;
          output_tokens: number | null;
          profile_id: string | null;
          prompt_tokens: number | null;
          prompt_version: string | null;
          retry_reason: string | null;
          service: string;
          started_at: string;
          status: string;
          step: string | null;
          target_id: string | null;
          target_kind: string | null;
          thoughts_tokens: number | null;
          total_tokens: number | null;
          trace_id: string;
          transport_attempt: number;
          validation: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempt?: number;
          cached_tokens?: number | null;
          call_key?: string | null;
          created_at?: string;
          error_code?: string | null;
          error_message?: string | null;
          feature: string;
          finish_reason?: string | null;
          id?: string;
          input_chars?: number | null;
          issue_codes?: string[] | null;
          kind: string;
          latency_ms: number;
          model: string;
          output_chars?: number | null;
          output_tokens?: number | null;
          profile_id?: string | null;
          prompt_tokens?: number | null;
          prompt_version?: string | null;
          retry_reason?: string | null;
          service: string;
          started_at: string;
          status: string;
          step?: string | null;
          target_id?: string | null;
          target_kind?: string | null;
          thoughts_tokens?: number | null;
          total_tokens?: number | null;
          trace_id: string;
          transport_attempt?: number;
          validation?: string | null;
        };
        Update: {
          attempt?: number;
          cached_tokens?: number | null;
          call_key?: string | null;
          created_at?: string;
          error_code?: string | null;
          error_message?: string | null;
          feature?: string;
          finish_reason?: string | null;
          id?: string;
          input_chars?: number | null;
          issue_codes?: string[] | null;
          kind?: string;
          latency_ms?: number;
          model?: string;
          output_chars?: number | null;
          output_tokens?: number | null;
          profile_id?: string | null;
          prompt_tokens?: number | null;
          prompt_version?: string | null;
          retry_reason?: string | null;
          service?: string;
          started_at?: string;
          status?: string;
          step?: string | null;
          target_id?: string | null;
          target_kind?: string | null;
          thoughts_tokens?: number | null;
          total_tokens?: number | null;
          trace_id?: string;
          transport_attempt?: number;
          validation?: string | null;
        };
        Relationships: [];
      };
      ai_retrieval_events: {
        Row: {
          cited_resource_ids: string[] | null;
          created_at: string;
          degraded: boolean;
          embed_ms: number | null;
          error_message: string | null;
          feature: string;
          hit_resource_ids: string[] | null;
          id: string;
          injected_chars: number | null;
          kind: string;
          knowledge_type: string | null;
          latency_ms: number;
          match_count_requested: number | null;
          packed_hits: number | null;
          profile_id: string | null;
          raw_hits: number | null;
          service: string;
          source: string | null;
          started_at: string;
          status: string;
          step: string | null;
          target_id: string | null;
          target_kind: string | null;
          threshold: number | null;
          top_score: number | null;
          trace_id: string;
        };
        ComputedFields: never;
        Insert: {
          cited_resource_ids?: string[] | null;
          created_at?: string;
          degraded?: boolean;
          embed_ms?: number | null;
          error_message?: string | null;
          feature: string;
          hit_resource_ids?: string[] | null;
          id?: string;
          injected_chars?: number | null;
          kind: string;
          knowledge_type?: string | null;
          latency_ms: number;
          match_count_requested?: number | null;
          packed_hits?: number | null;
          profile_id?: string | null;
          raw_hits?: number | null;
          service: string;
          source?: string | null;
          started_at: string;
          status: string;
          step?: string | null;
          target_id?: string | null;
          target_kind?: string | null;
          threshold?: number | null;
          top_score?: number | null;
          trace_id: string;
        };
        Update: {
          cited_resource_ids?: string[] | null;
          created_at?: string;
          degraded?: boolean;
          embed_ms?: number | null;
          error_message?: string | null;
          feature?: string;
          hit_resource_ids?: string[] | null;
          id?: string;
          injected_chars?: number | null;
          kind?: string;
          knowledge_type?: string | null;
          latency_ms?: number;
          match_count_requested?: number | null;
          packed_hits?: number | null;
          profile_id?: string | null;
          raw_hits?: number | null;
          service?: string;
          source?: string | null;
          started_at?: string;
          status?: string;
          step?: string | null;
          target_id?: string | null;
          target_kind?: string | null;
          threshold?: number | null;
          top_score?: number | null;
          trace_id?: string;
        };
        Relationships: [];
      };
      alimtalk_send_logs: {
        Row: {
          channel: string;
          dedupe_key: string | null;
          id: number;
          message: string;
          meta: NonNullable<Json>;
          phone: string;
          profile_id: string | null;
          provider_code: string | null;
          provider_message: string | null;
          provider_msg_id: string | null;
          sent_at: string;
          status: string;
          subject: string | null;
          template_key: string;
        };
        ComputedFields: never;
        Insert: {
          channel: string;
          dedupe_key?: string | null;
          id?: never;
          message: string;
          meta?: NonNullable<Json>;
          phone: string;
          profile_id?: string | null;
          provider_code?: string | null;
          provider_message?: string | null;
          provider_msg_id?: string | null;
          sent_at?: string;
          status: string;
          subject?: string | null;
          template_key: string;
        };
        Update: {
          channel?: string;
          dedupe_key?: string | null;
          id?: never;
          message?: string;
          meta?: NonNullable<Json>;
          phone?: string;
          profile_id?: string | null;
          provider_code?: string | null;
          provider_message?: string | null;
          provider_msg_id?: string | null;
          sent_at?: string;
          status?: string;
          subject?: string | null;
          template_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "alimtalk_send_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      app_settings: {
        Row: {
          key: string;
          updated_at: string;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          updated_at?: string;
          value: NonNullable<Json>;
        };
        Update: {
          key?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
        };
        Relationships: [];
      };
      banners: {
        Row: {
          button_link: string | null;
          button_text: string | null;
          created_at: string | null;
          display_seconds: number;
          end_date: string | null;
          highlight: string | null;
          id: number;
          image_url: string | null;
          is_active: boolean | null;
          sort_order: number | null;
          start_date: string | null;
          subtitle: string | null;
          tenant_id: string | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          button_link?: string | null;
          button_text?: string | null;
          created_at?: string | null;
          display_seconds?: number;
          end_date?: string | null;
          highlight?: string | null;
          id?: number;
          image_url?: string | null;
          is_active?: boolean | null;
          sort_order?: number | null;
          start_date?: string | null;
          subtitle?: string | null;
          tenant_id?: string | null;
          title: string;
          updated_at?: string | null;
        };
        Update: {
          button_link?: string | null;
          button_text?: string | null;
          created_at?: string | null;
          display_seconds?: number;
          end_date?: string | null;
          highlight?: string | null;
          id?: number;
          image_url?: string | null;
          is_active?: boolean | null;
          sort_order?: number | null;
          start_date?: string | null;
          subtitle?: string | null;
          tenant_id?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "banners_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      board_views: {
        Row: {
          created_at: string;
          post_id: string;
          source: string;
          viewed_on: string;
          viewer_key: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          post_id: string;
          source: string;
          viewed_on: string;
          viewer_key: string;
        };
        Update: {
          created_at?: string;
          post_id?: string;
          source?: string;
          viewed_on?: string;
          viewer_key?: string;
        };
        Relationships: [];
      };
      bundle_items: {
        Row: {
          component_product_id: string | null;
          created_at: string;
          duration_months: number | null;
          list_price: number;
          product_id: string;
          program_key: string;
          session_quota: number | null;
          sort_order: number | null;
          validity_days: number | null;
        };
        ComputedFields: never;
        Insert: {
          component_product_id?: string | null;
          created_at?: string;
          duration_months?: number | null;
          list_price: number;
          product_id: string;
          program_key: string;
          session_quota?: number | null;
          sort_order?: number | null;
          validity_days?: number | null;
        };
        Update: {
          component_product_id?: string | null;
          created_at?: string;
          duration_months?: number | null;
          list_price?: number;
          product_id?: string;
          program_key?: string;
          session_quota?: number | null;
          sort_order?: number | null;
          validity_days?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "bundle_items_component_product_id_fkey";
            columns: ["component_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bundle_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bundle_items_program_key_fkey";
            columns: ["program_key"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["program_key"];
          },
        ];
      };
      class_groups: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          id: string;
          name: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name: string;
          tenant_id: string;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_groups_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      classes: {
        Row: {
          capacity: number | null;
          created_at: string;
          grade: string | null;
          group_id: string | null;
          id: string;
          name: string;
          school_year: number;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          capacity?: number | null;
          created_at?: string;
          grade?: string | null;
          group_id?: string | null;
          id?: string;
          name: string;
          school_year: number;
          tenant_id: string;
        };
        Update: {
          capacity?: number | null;
          created_at?: string;
          grade?: string | null;
          group_id?: string | null;
          id?: string;
          name?: string;
          school_year?: number;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "classes_group_id_tenant_id_fkey";
            columns: ["group_id", "tenant_id"];
            isOneToOne: false;
            referencedRelation: "class_groups";
            referencedColumns: ["id", "tenant_id"];
          },
          {
            foreignKeyName: "classes_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      column_categories: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          label: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          label: string;
          sort_order?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          label?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      company_news: {
        Row: {
          attachments: NonNullable<Json>;
          category: string | null;
          content: string | null;
          created_at: string;
          file_name: string | null;
          file_url: string | null;
          id: string;
          image_url: string | null;
          image_urls: NonNullable<Json>;
          is_active: boolean;
          is_pinned: boolean;
          sort_order: number;
          title: string;
          updated_at: string;
          view_count: number;
        };
        ComputedFields: never;
        Insert: {
          attachments?: NonNullable<Json>;
          category?: string | null;
          content?: string | null;
          created_at?: string;
          file_name?: string | null;
          file_url?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean;
          is_pinned?: boolean;
          sort_order?: number;
          title: string;
          updated_at?: string;
          view_count?: number;
        };
        Update: {
          attachments?: NonNullable<Json>;
          category?: string | null;
          content?: string | null;
          created_at?: string;
          file_name?: string | null;
          file_url?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean;
          is_pinned?: boolean;
          sort_order?: number;
          title?: string;
          updated_at?: string;
          view_count?: number;
        };
        Relationships: [];
      };
      counsel_statuses: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          school_year: number;
          status: string;
          student_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          school_year: number;
          status: string;
          student_id: string;
          tenant_id: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          school_year?: number;
          status?: string;
          student_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counsel_statuses_changed_by_fkey";
            columns: ["changed_by"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counsel_statuses_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counsel_statuses_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      coupon_codes: {
        Row: {
          code: string;
          coupon_id: string;
          created_at: string;
          id: string;
          max_redemptions: number | null;
          tenant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          coupon_id: string;
          created_at?: string;
          id?: string;
          max_redemptions?: number | null;
          tenant_id?: string | null;
        };
        Update: {
          code?: string;
          coupon_id?: string;
          created_at?: string;
          id?: string;
          max_redemptions?: number | null;
          tenant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_codes_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupon_wallet_state";
            referencedColumns: ["coupon_id"];
          },
          {
            foreignKeyName: "coupon_codes_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_codes_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      coupon_grants: {
        Row: {
          coupon_id: string;
          granted_at: string;
          granted_by: string;
          id: number;
          revoke_reason: string | null;
          revoked_at: string | null;
          user_id: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          coupon_id: string;
          granted_at?: string;
          granted_by: string;
          id?: never;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          user_id: string;
          valid_until?: string | null;
        };
        Update: {
          coupon_id?: string;
          granted_at?: string;
          granted_by?: string;
          id?: never;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          user_id?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_grants_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupon_wallet_state";
            referencedColumns: ["coupon_id"];
          },
          {
            foreignKeyName: "coupon_grants_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
        ];
      };
      coupon_redemptions: {
        Row: {
          code_id: string | null;
          coupon_id: string;
          created_at: string;
          discount_amount: number;
          grant_id: string | null;
          id: number;
          order_id: string | null;
          order_item_ids: number[] | null;
          org_code_id: string | null;
          student_id: string | null;
          user_id: string | null;
          void_reason: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          code_id?: string | null;
          coupon_id: string;
          created_at?: string;
          discount_amount: number;
          grant_id?: string | null;
          id?: never;
          order_id?: string | null;
          order_item_ids?: number[] | null;
          org_code_id?: string | null;
          student_id?: string | null;
          user_id?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Update: {
          code_id?: string | null;
          coupon_id?: string;
          created_at?: string;
          discount_amount?: number;
          grant_id?: string | null;
          id?: never;
          order_id?: string | null;
          order_item_ids?: number[] | null;
          org_code_id?: string | null;
          student_id?: string | null;
          user_id?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_code_id_fkey";
            columns: ["code_id"];
            isOneToOne: false;
            referencedRelation: "coupon_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupon_wallet_state";
            referencedColumns: ["coupon_id"];
          },
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_grant_id_fkey";
            columns: ["grant_id"];
            isOneToOne: false;
            referencedRelation: "program_access_grants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_org_code_id_fkey";
            columns: ["org_code_id"];
            isOneToOne: false;
            referencedRelation: "coupon_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      coupon_target_users: {
        Row: {
          coupon_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          coupon_id: string;
          user_id: string;
        };
        Update: {
          coupon_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_target_users_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: true;
            referencedRelation: "coupon_wallet_state";
            referencedColumns: ["coupon_id"];
          },
          {
            foreignKeyName: "coupon_target_users_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: true;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_target_users_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      coupons: {
        Row: {
          benefit_type: string;
          code: string | null;
          code_shape: string | null;
          created_at: string;
          discount_amount: number | null;
          discount_rate: number | null;
          discount_type: string;
          ended_at: string | null;
          excluded_product_ids: string[];
          grant_after_30_days: boolean;
          grant_on_first_order: boolean;
          grant_on_signup: boolean;
          grant_type: string;
          id: string;
          is_active: boolean;
          is_draft: boolean;
          max_discount_amount: number | null;
          max_redemptions: number | null;
          max_uses_per_user: number | null;
          min_amount: number;
          no_expiry: boolean;
          org_code: string | null;
          org_codes: Json | null;
          registered_at: string;
          scope_category_keys: string[];
          scope_product_ids: string[];
          scope_type: string;
          service_months: number | null;
          service_program_key: string | null;
          service_sessions: number | null;
          slug: string;
          stackable: boolean;
          target_customer_id: string | null;
          target_tenant_ids: string[] | null;
          target_type: string | null;
          tenant_id: string | null;
          title: string;
          valid_days: number | null;
          valid_from: string | null;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          benefit_type?: string;
          code?: string | null;
          code_shape?: string | null;
          created_at?: string;
          discount_amount?: number | null;
          discount_rate?: number | null;
          discount_type?: string;
          ended_at?: string | null;
          excluded_product_ids?: string[];
          grant_after_30_days?: boolean;
          grant_on_first_order?: boolean;
          grant_on_signup?: boolean;
          grant_type?: string;
          id?: string;
          is_active?: boolean;
          is_draft?: boolean;
          max_discount_amount?: number | null;
          max_redemptions?: number | null;
          max_uses_per_user?: number | null;
          min_amount?: number;
          no_expiry?: boolean;
          org_code?: string | null;
          org_codes?: Json | null;
          registered_at?: string;
          scope_category_keys?: string[];
          scope_product_ids?: string[];
          scope_type?: string;
          service_months?: number | null;
          service_program_key?: string | null;
          service_sessions?: number | null;
          slug: string;
          stackable?: boolean;
          target_customer_id?: string | null;
          target_tenant_ids?: string[] | null;
          target_type?: string | null;
          tenant_id?: string | null;
          title: string;
          valid_days?: number | null;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Update: {
          benefit_type?: string;
          code?: string | null;
          code_shape?: string | null;
          created_at?: string;
          discount_amount?: number | null;
          discount_rate?: number | null;
          discount_type?: string;
          ended_at?: string | null;
          excluded_product_ids?: string[];
          grant_after_30_days?: boolean;
          grant_on_first_order?: boolean;
          grant_on_signup?: boolean;
          grant_type?: string;
          id?: string;
          is_active?: boolean;
          is_draft?: boolean;
          max_discount_amount?: number | null;
          max_redemptions?: number | null;
          max_uses_per_user?: number | null;
          min_amount?: number;
          no_expiry?: boolean;
          org_code?: string | null;
          org_codes?: Json | null;
          registered_at?: string;
          scope_category_keys?: string[];
          scope_product_ids?: string[];
          scope_type?: string;
          service_months?: number | null;
          service_program_key?: string | null;
          service_sessions?: number | null;
          slug?: string;
          stackable?: boolean;
          target_customer_id?: string | null;
          target_tenant_ids?: string[] | null;
          target_type?: string | null;
          tenant_id?: string | null;
          title?: string;
          valid_days?: number | null;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coupons_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      daily_entries: {
        Row: {
          class_name: string | null;
          created_at: string | null;
          entry_date: string | null;
          id: string;
          memo: string | null;
          name: string;
          phone: string | null;
          program_name: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          class_name?: string | null;
          created_at?: string | null;
          entry_date?: string | null;
          id?: string;
          memo?: string | null;
          name?: string;
          phone?: string | null;
          program_name?: string | null;
          updated_at?: string | null;
        };
        Update: {
          class_name?: string | null;
          created_at?: string | null;
          entry_date?: string | null;
          id?: string;
          memo?: string | null;
          name?: string;
          phone?: string | null;
          program_name?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      daily_settlements: {
        Row: {
          created_at: string | null;
          id: string;
          memo: string | null;
          settlement_date: string | null;
          total_discount_amount: number | null;
          total_paid_amount: number | null;
          total_refund_amount: number | null;
          total_sale_amount: number | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          memo?: string | null;
          settlement_date?: string | null;
          total_discount_amount?: number | null;
          total_paid_amount?: number | null;
          total_refund_amount?: number | null;
          total_sale_amount?: number | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          memo?: string | null;
          settlement_date?: string | null;
          total_discount_amount?: number | null;
          total_paid_amount?: number | null;
          total_refund_amount?: number | null;
          total_sale_amount?: number | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      diagnosis_attempts: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          ledger_id: string | null;
          profile_id: string;
          reason: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          kind: string;
          ledger_id?: string | null;
          profile_id: string;
          reason?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          ledger_id?: string | null;
          profile_id?: string;
          reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "diagnosis_attempts_ledger_id_fkey";
            columns: ["ledger_id"];
            isOneToOne: false;
            referencedRelation: "performance_credit_ledger";
            referencedColumns: ["id"];
          },
        ];
      };
      diagnosis_reports: {
        Row: {
          attempt_id: string;
          created_at: string;
          diagnosed_at: string;
          payload: NonNullable<Json>;
          profile_id: string;
          schema_version: string;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          attempt_id: string;
          created_at?: string;
          diagnosed_at: string;
          payload: NonNullable<Json>;
          profile_id: string;
          schema_version: string;
          snapshot: NonNullable<Json>;
        };
        Update: {
          attempt_id?: string;
          created_at?: string;
          diagnosed_at?: string;
          payload?: NonNullable<Json>;
          profile_id?: string;
          schema_version?: string;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "diagnosis_reports_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: true;
            referencedRelation: "diagnosis_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "diagnosis_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      enrollment_changes: {
        Row: {
          base_version: number | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decided_teacher_id: string | null;
          from_class_id: string | null;
          from_grade: string | null;
          from_number: number | null;
          id: string;
          kind: string;
          proxy_session_id: string | null;
          reason: string | null;
          reject_reason: string | null;
          requested_by: string | null;
          school_year: number;
          status: string;
          student_id: string;
          tenant_id: string;
          to_class_id: string | null;
          to_grade: string | null;
          to_number: number | null;
        };
        ComputedFields: never;
        Insert: {
          base_version?: number | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decided_teacher_id?: string | null;
          from_class_id?: string | null;
          from_grade?: string | null;
          from_number?: number | null;
          id?: string;
          kind: string;
          proxy_session_id?: string | null;
          reason?: string | null;
          reject_reason?: string | null;
          requested_by?: string | null;
          school_year: number;
          status: string;
          student_id: string;
          tenant_id: string;
          to_class_id?: string | null;
          to_grade?: string | null;
          to_number?: number | null;
        };
        Update: {
          base_version?: number | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decided_teacher_id?: string | null;
          from_class_id?: string | null;
          from_grade?: string | null;
          from_number?: number | null;
          id?: string;
          kind?: string;
          proxy_session_id?: string | null;
          reason?: string | null;
          reject_reason?: string | null;
          requested_by?: string | null;
          school_year?: number;
          status?: string;
          student_id?: string;
          tenant_id?: string;
          to_class_id?: string | null;
          to_grade?: string | null;
          to_number?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "enrollment_changes_decided_teacher_id_fkey";
            columns: ["decided_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollment_changes_from_class_id_fkey";
            columns: ["from_class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollment_changes_proxy_session_id_fkey";
            columns: ["proxy_session_id"];
            isOneToOne: false;
            referencedRelation: "proxy_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollment_changes_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollment_changes_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollment_changes_to_class_id_fkey";
            columns: ["to_class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      enrollments: {
        Row: {
          application_status: string | null;
          category_name: string | null;
          class_name: string | null;
          created_at: string | null;
          discount_amount: number | null;
          grade: string | null;
          guardian_name: string | null;
          id: string;
          memo: string | null;
          order_id: string | null;
          paid_amount: number | null;
          payment_status: string | null;
          phone: string | null;
          price: number | null;
          profile_id: string | null;
          program_name: string | null;
          school_name: string | null;
          student_name: string | null;
          term_name: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_status?: string | null;
          category_name?: string | null;
          class_name?: string | null;
          created_at?: string | null;
          discount_amount?: number | null;
          grade?: string | null;
          guardian_name?: string | null;
          id?: string;
          memo?: string | null;
          order_id?: string | null;
          paid_amount?: number | null;
          payment_status?: string | null;
          phone?: string | null;
          price?: number | null;
          profile_id?: string | null;
          program_name?: string | null;
          school_name?: string | null;
          student_name?: string | null;
          term_name?: string | null;
          updated_at?: string | null;
        };
        Update: {
          application_status?: string | null;
          category_name?: string | null;
          class_name?: string | null;
          created_at?: string | null;
          discount_amount?: number | null;
          grade?: string | null;
          guardian_name?: string | null;
          id?: string;
          memo?: string | null;
          order_id?: string | null;
          paid_amount?: number | null;
          payment_status?: string | null;
          phone?: string | null;
          price?: number | null;
          profile_id?: string | null;
          program_name?: string | null;
          school_name?: string | null;
          student_name?: string | null;
          term_name?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "enrollments_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollments_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      faqs: {
        Row: {
          answer: string | null;
          category: string;
          content_json: Json | null;
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          question: string;
          sort_order: number | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          answer?: string | null;
          category?: string;
          content_json?: Json | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          question?: string;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Update: {
          answer?: string | null;
          category?: string;
          content_json?: Json | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          question?: string;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      footer_operator_images: {
        Row: {
          created_at: string;
          id: number;
          image_url: string;
          is_active: boolean;
          sort_order: number;
          tenant_id: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          image_url: string;
          is_active?: boolean;
          sort_order?: number;
          tenant_id?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          image_url?: string;
          is_active?: boolean;
          sort_order?: number;
          tenant_id?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "footer_operator_images_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      galleries: {
        Row: {
          banner_image_url: string | null;
          category: string | null;
          content: string | null;
          content_json: Json | null;
          created_at: string | null;
          id: string;
          image_url: string | null;
          image_urls: NonNullable<Json>;
          is_active: boolean | null;
          is_featured: boolean;
          link_url: string | null;
          published_at: string | null;
          sort_order: number | null;
          title: string;
          updated_at: string | null;
          video_duration_seconds: number | null;
          view_count: number;
        };
        ComputedFields: never;
        Insert: {
          banner_image_url?: string | null;
          category?: string | null;
          content?: string | null;
          content_json?: Json | null;
          created_at?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          is_featured?: boolean;
          link_url?: string | null;
          published_at?: string | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
          video_duration_seconds?: number | null;
          view_count?: number;
        };
        Update: {
          banner_image_url?: string | null;
          category?: string | null;
          content?: string | null;
          content_json?: Json | null;
          created_at?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          is_featured?: boolean;
          link_url?: string | null;
          published_at?: string | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
          video_duration_seconds?: number | null;
          view_count?: number;
        };
        Relationships: [];
      };
      goal_advice_cache: {
        Row: {
          created_at: string;
          generated_for: string;
          id: number;
          origin: string;
          payload: NonNullable<Json>;
          profile_id: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          generated_for: string;
          id?: never;
          origin: string;
          payload: NonNullable<Json>;
          profile_id: string;
          source: string;
        };
        Update: {
          created_at?: string;
          generated_for?: string;
          id?: never;
          origin?: string;
          payload?: NonNullable<Json>;
          profile_id?: string;
          source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_advice_cache_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_advice_cache_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_daily_records: {
        Row: {
          achievement: string;
          body_condition: string;
          created_at: string;
          delta_ideal_jungsi: number;
          delta_ideal_susi: number;
          delta_min_jungsi: number;
          delta_min_susi: number;
          focus: string;
          id: number;
          memo: string;
          profile_id: string;
          reasons: string[];
          record_date: string;
          record_index: number;
          study_hours: number;
          submitted_at: string;
          submitted_on: string;
          target_ideal_hours: number;
          target_min_hours: number;
          tasks: string[];
          updated_at: string;
          virtual_day_index: number | null;
        };
        ComputedFields: never;
        Insert: {
          achievement?: string;
          body_condition?: string;
          created_at?: string;
          delta_ideal_jungsi?: number;
          delta_ideal_susi?: number;
          delta_min_jungsi?: number;
          delta_min_susi?: number;
          focus?: string;
          id?: number;
          memo?: string;
          profile_id: string;
          reasons?: string[];
          record_date: string;
          record_index: number;
          study_hours?: number;
          submitted_at?: string;
          submitted_on: string;
          target_ideal_hours?: number;
          target_min_hours?: number;
          tasks?: string[];
          updated_at?: string;
          virtual_day_index?: never;
        };
        Update: {
          achievement?: string;
          body_condition?: string;
          created_at?: string;
          delta_ideal_jungsi?: number;
          delta_ideal_susi?: number;
          delta_min_jungsi?: number;
          delta_min_susi?: number;
          focus?: string;
          id?: number;
          memo?: string;
          profile_id?: string;
          reasons?: string[];
          record_date?: string;
          record_index?: number;
          study_hours?: number;
          submitted_at?: string;
          submitted_on?: string;
          target_ideal_hours?: number;
          target_min_hours?: number;
          tasks?: string[];
          updated_at?: string;
          virtual_day_index?: never;
        };
        Relationships: [
          {
            foreignKeyName: "goal_daily_records_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_daily_records_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_direction_reports: {
        Row: {
          created_at: string;
          id: number;
          kind: string;
          payload: NonNullable<Json>;
          profile_id: string;
          snapshot: NonNullable<Json>;
          source_label: string;
          source_type: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          kind: string;
          payload: NonNullable<Json>;
          profile_id: string;
          snapshot: NonNullable<Json>;
          source_label: string;
          source_type: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          kind?: string;
          payload?: NonNullable<Json>;
          profile_id?: string;
          snapshot?: NonNullable<Json>;
          source_label?: string;
          source_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_direction_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_direction_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_mentor_comments: {
        Row: {
          body: string;
          created_at: string;
          id: number;
          period_key: string;
          period_type: string;
          profile_id: string;
          updated_at: string;
          written_at: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          id?: number;
          period_key: string;
          period_type: string;
          profile_id: string;
          updated_at?: string;
          written_at?: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: number;
          period_key?: string;
          period_type?: string;
          profile_id?: string;
          updated_at?: string;
          written_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_mentor_comments_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_mentor_comments_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_plan_tasks: {
        Row: {
          created_at: string;
          done: boolean;
          duration_minutes: number;
          id: number;
          page_from: number | null;
          page_to: number | null;
          plan_date: string;
          profile_id: string;
          sort_order: number;
          status: string;
          subject: string;
          title: string;
          updated_at: string;
          workbook_id: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          done?: boolean;
          duration_minutes?: number;
          id?: number;
          page_from?: number | null;
          page_to?: number | null;
          plan_date: string;
          profile_id: string;
          sort_order?: number;
          status?: string;
          subject: string;
          title: string;
          updated_at?: string;
          workbook_id?: number | null;
        };
        Update: {
          created_at?: string;
          done?: boolean;
          duration_minutes?: number;
          id?: number;
          page_from?: number | null;
          page_to?: number | null;
          plan_date?: string;
          profile_id?: string;
          sort_order?: number;
          status?: string;
          subject?: string;
          title?: string;
          updated_at?: string;
          workbook_id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "goal_plan_tasks_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_plan_tasks_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_plan_tasks_workbook_id_fkey";
            columns: ["workbook_id"];
            isOneToOne: false;
            referencedRelation: "goal_workbooks";
            referencedColumns: ["id"];
          },
        ];
      };
      goal_probability_logs: {
        Row: {
          created_at: string;
          id: number;
          ideal_jungsi: number | null;
          ideal_susi: number;
          min_jungsi: number | null;
          min_susi: number;
          profile_id: string;
          reason: string;
          source_record_id: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          ideal_jungsi?: number | null;
          ideal_susi: number;
          min_jungsi?: number | null;
          min_susi: number;
          profile_id: string;
          reason: string;
          source_record_id?: number | null;
        };
        Update: {
          created_at?: string;
          id?: number;
          ideal_jungsi?: number | null;
          ideal_susi?: number;
          min_jungsi?: number | null;
          min_susi?: number;
          profile_id?: string;
          reason?: string;
          source_record_id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "goal_probability_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_probability_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_probability_logs_source_record_id_fkey";
            columns: ["source_record_id"];
            isOneToOne: false;
            referencedRelation: "goal_daily_records";
            referencedColumns: ["id"];
          },
        ];
      };
      goal_schedules: {
        Row: {
          category: string;
          created_at: string;
          due_date: string;
          id: number;
          memo: string;
          profile_id: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string;
          due_date: string;
          id?: number;
          memo?: string;
          profile_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          due_date?: string;
          id?: number;
          memo?: string;
          profile_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_schedules_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_schedules_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_students: {
        Row: {
          actual_start_date: string | null;
          base_ideal_jungsi: number | null;
          base_ideal_susi: number | null;
          base_min_jungsi: number | null;
          base_min_susi: number | null;
          converted_grade: number | null;
          created_at: string;
          current_mogo: number | null;
          current_score: number | null;
          grade: string;
          ideal_department: string;
          ideal_jungsi_cut: number | null;
          ideal_naesin_cut: number | null;
          ideal_university: string;
          last_mogo_exam: string;
          last_naesin_exam: string;
          min_department: string;
          min_jungsi_cut: number | null;
          min_naesin_cut: number | null;
          min_university: string;
          mock_exam_scores: Json | null;
          naesin_scores: Json | null;
          onboarded_at: string | null;
          profile_id: string;
          rate_ideal_jungsi: number | null;
          rate_ideal_susi: number | null;
          rate_min_jungsi: number | null;
          rate_min_susi: number | null;
          remain_mogo: number;
          remain_naesin: number;
          school_type: string;
          status: string;
          study_schedule: NonNullable<Json>;
          updated_at: string;
          week_ideal: number;
          week_min: number;
          week_schedule_input: Json | null;
        };
        ComputedFields: never;
        Insert: {
          actual_start_date?: string | null;
          base_ideal_jungsi?: number | null;
          base_ideal_susi?: number | null;
          base_min_jungsi?: number | null;
          base_min_susi?: number | null;
          converted_grade?: number | null;
          created_at?: string;
          current_mogo?: number | null;
          current_score?: number | null;
          grade: string;
          ideal_department?: string;
          ideal_jungsi_cut?: number | null;
          ideal_naesin_cut?: number | null;
          ideal_university?: string;
          last_mogo_exam?: string;
          last_naesin_exam?: string;
          min_department?: string;
          min_jungsi_cut?: number | null;
          min_naesin_cut?: number | null;
          min_university?: string;
          mock_exam_scores?: Json | null;
          naesin_scores?: Json | null;
          onboarded_at?: string | null;
          profile_id: string;
          rate_ideal_jungsi?: number | null;
          rate_ideal_susi?: number | null;
          rate_min_jungsi?: number | null;
          rate_min_susi?: number | null;
          remain_mogo?: number;
          remain_naesin?: number;
          school_type: string;
          status?: string;
          study_schedule?: NonNullable<Json>;
          updated_at?: string;
          week_ideal?: number;
          week_min?: number;
          week_schedule_input?: Json | null;
        };
        Update: {
          actual_start_date?: string | null;
          base_ideal_jungsi?: number | null;
          base_ideal_susi?: number | null;
          base_min_jungsi?: number | null;
          base_min_susi?: number | null;
          converted_grade?: number | null;
          created_at?: string;
          current_mogo?: number | null;
          current_score?: number | null;
          grade?: string;
          ideal_department?: string;
          ideal_jungsi_cut?: number | null;
          ideal_naesin_cut?: number | null;
          ideal_university?: string;
          last_mogo_exam?: string;
          last_naesin_exam?: string;
          min_department?: string;
          min_jungsi_cut?: number | null;
          min_naesin_cut?: number | null;
          min_university?: string;
          mock_exam_scores?: Json | null;
          naesin_scores?: Json | null;
          onboarded_at?: string | null;
          profile_id?: string;
          rate_ideal_jungsi?: number | null;
          rate_ideal_susi?: number | null;
          rate_min_jungsi?: number | null;
          rate_min_susi?: number | null;
          remain_mogo?: number;
          remain_naesin?: number;
          school_type?: string;
          status?: string;
          study_schedule?: NonNullable<Json>;
          updated_at?: string;
          week_ideal?: number;
          week_min?: number;
          week_schedule_input?: Json | null;
        };
        Relationships: [];
      };
      goal_subject_targets: {
        Row: {
          created_at: string;
          profile_id: string;
          subject: string;
          target_hours: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          profile_id: string;
          subject: string;
          target_hours: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          profile_id?: string;
          subject?: string;
          target_hours?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_subject_targets_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_subject_targets_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_timer_sessions: {
        Row: {
          created_at: string;
          duration_seconds: number | null;
          end_reason: string | null;
          ended_at: string | null;
          id: number;
          last_heartbeat_at: string | null;
          profile_id: string;
          session_date: string;
          started_at: string;
          subject: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_seconds?: number | null;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: number;
          last_heartbeat_at?: string | null;
          profile_id: string;
          session_date: string;
          started_at: string;
          subject: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          duration_seconds?: number | null;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: number;
          last_heartbeat_at?: string | null;
          profile_id?: string;
          session_date?: string;
          started_at?: string;
          subject?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_timer_sessions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_timer_sessions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_timer_subjects: {
        Row: {
          created_at: string;
          profile_id: string;
          sort_order: number;
          subject: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          profile_id: string;
          sort_order?: number;
          subject: string;
        };
        Update: {
          created_at?: string;
          profile_id?: string;
          sort_order?: number;
          subject?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_timer_subjects_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_timer_subjects_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      goal_university_cuts: {
        Row: {
          avg_cut: number | null;
          created_at: string;
          cut_type: string;
          department_key: string;
          department_name: string;
          id: number;
          is_active: boolean;
          note: string | null;
          source: string | null;
          source_year: number | null;
          university_key: string;
          university_name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avg_cut?: number | null;
          created_at?: string;
          cut_type: string;
          department_key?: string;
          department_name?: string;
          id?: number;
          is_active?: boolean;
          note?: string | null;
          source?: string | null;
          source_year?: number | null;
          university_key: string;
          university_name: string;
          updated_at?: string;
        };
        Update: {
          avg_cut?: number | null;
          created_at?: string;
          cut_type?: string;
          department_key?: string;
          department_name?: string;
          id?: number;
          is_active?: boolean;
          note?: string | null;
          source?: string | null;
          source_year?: number | null;
          university_key?: string;
          university_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      goal_workbooks: {
        Row: {
          created_at: string;
          current_page: number;
          id: number;
          profile_id: string;
          shelved_at: string | null;
          status: string;
          subject: string;
          title: string;
          total_pages: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          current_page?: number;
          id?: never;
          profile_id: string;
          shelved_at?: string | null;
          status?: string;
          subject: string;
          title: string;
          total_pages: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          current_page?: number;
          id?: never;
          profile_id?: string;
          shelved_at?: string | null;
          status?: string;
          subject?: string;
          title?: string;
          total_pages?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goal_workbooks_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_student_state";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "goal_workbooks_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "goal_students";
            referencedColumns: ["profile_id"];
          },
        ];
      };
      growth_plan_items: {
        Row: {
          axis: string | null;
          carried_from_report_id: string | null;
          category: string | null;
          created_at: string;
          deadline: string | null;
          description: string | null;
          done_at: string | null;
          done_ref_id: string | null;
          done_source_program: string | null;
          id: string;
          period: string;
          period_label: string | null;
          priority: string;
          profile_id: string;
          program: string;
          report_id: string;
          sort_order: number;
          status: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          axis?: string | null;
          carried_from_report_id?: string | null;
          category?: string | null;
          created_at?: string;
          deadline?: string | null;
          description?: string | null;
          done_at?: string | null;
          done_ref_id?: string | null;
          done_source_program?: string | null;
          id?: string;
          period: string;
          period_label?: string | null;
          priority: string;
          profile_id: string;
          program: string;
          report_id: string;
          sort_order?: number;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          axis?: string | null;
          carried_from_report_id?: string | null;
          category?: string | null;
          created_at?: string;
          deadline?: string | null;
          description?: string | null;
          done_at?: string | null;
          done_ref_id?: string | null;
          done_source_program?: string | null;
          id?: string;
          period?: string;
          period_label?: string | null;
          priority?: string;
          profile_id?: string;
          program?: string;
          report_id?: string;
          sort_order?: number;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "growth_plan_items_carried_from_report_id_fkey";
            columns: ["carried_from_report_id"];
            isOneToOne: false;
            referencedRelation: "growth_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "growth_plan_items_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "growth_plan_items_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "growth_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      growth_profiles: {
        Row: {
          profile_id: string;
          survey_answers: NonNullable<Json>;
          survey_saved_at: string | null;
          track: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          profile_id: string;
          survey_answers?: NonNullable<Json>;
          survey_saved_at?: string | null;
          track?: string | null;
          updated_at?: string;
        };
        Update: {
          profile_id?: string;
          survey_answers?: NonNullable<Json>;
          survey_saved_at?: string | null;
          track?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "growth_profiles_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      growth_reports: {
        Row: {
          activity_ids: string[];
          axis_scores: Json | null;
          consistency: Json | null;
          created_at: string;
          current_step: number;
          grade_inputs: Json | null;
          grade_subthemes: Json | null;
          id: string;
          issued_at: string | null;
          last_activity_at: string;
          ledger_id: string | null;
          ledger_reversed_at: string | null;
          model_attempt_count: number;
          narrative_theme: string | null;
          profile_id: string;
          schema_version: number;
          sections: Json | null;
          signals: Json | null;
          stage: string | null;
          status: string;
          step_state: NonNullable<Json>;
          survey_answers: Json | null;
          track: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activity_ids?: string[];
          axis_scores?: Json | null;
          consistency?: Json | null;
          created_at?: string;
          current_step?: number;
          grade_inputs?: Json | null;
          grade_subthemes?: Json | null;
          id?: string;
          issued_at?: string | null;
          last_activity_at?: string;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          model_attempt_count?: number;
          narrative_theme?: string | null;
          profile_id: string;
          schema_version?: number;
          sections?: Json | null;
          signals?: Json | null;
          stage?: string | null;
          status?: string;
          step_state?: NonNullable<Json>;
          survey_answers?: Json | null;
          track?: string | null;
          updated_at?: string;
        };
        Update: {
          activity_ids?: string[];
          axis_scores?: Json | null;
          consistency?: Json | null;
          created_at?: string;
          current_step?: number;
          grade_inputs?: Json | null;
          grade_subthemes?: Json | null;
          id?: string;
          issued_at?: string | null;
          last_activity_at?: string;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          model_attempt_count?: number;
          narrative_theme?: string | null;
          profile_id?: string;
          schema_version?: number;
          sections?: Json | null;
          signals?: Json | null;
          stage?: string | null;
          status?: string;
          step_state?: NonNullable<Json>;
          survey_answers?: Json | null;
          track?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "growth_reports_ledger_id_fkey";
            columns: ["ledger_id"];
            isOneToOne: false;
            referencedRelation: "performance_credit_ledger";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "growth_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      growth_uploads: {
        Row: {
          byte_size: number;
          consent_at: string;
          created_at: string;
          extracted: Json | null;
          extraction_error: string | null;
          extraction_status: string;
          file_name: string;
          grade_label: string | null;
          id: string;
          mime_type: string;
          profile_id: string;
          semester: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          consent_at: string;
          created_at?: string;
          extracted?: Json | null;
          extraction_error?: string | null;
          extraction_status?: string;
          file_name: string;
          grade_label?: string | null;
          id?: string;
          mime_type: string;
          profile_id: string;
          semester?: number | null;
          updated_at?: string;
        };
        Update: {
          byte_size?: number;
          consent_at?: string;
          created_at?: string;
          extracted?: Json | null;
          extraction_error?: string | null;
          extraction_status?: string;
          file_name?: string;
          grade_label?: string | null;
          id?: string;
          mime_type?: string;
          profile_id?: string;
          semester?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "growth_uploads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      home_acceptance_cards: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          image_url: string | null;
          is_active: boolean;
          link_url: string | null;
          open_new_window: boolean;
          result_title: string;
          sort_order: number;
          student_name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          link_url?: string | null;
          open_new_window?: boolean;
          result_title: string;
          sort_order?: number;
          student_name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          link_url?: string | null;
          open_new_window?: boolean;
          result_title?: string;
          sort_order?: number;
          student_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      home_mentor_strategies: {
        Row: {
          badge: string | null;
          card_width: number | null;
          consent_confirmed: boolean;
          created_at: string;
          description: string | null;
          id: string;
          is_active: boolean;
          link_url: string | null;
          mentor_name: string;
          open_new_window: boolean;
          photo_layout: Json | null;
          photo_url: string | null;
          sort_order: number;
          title: string;
          title_lines: Json | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          badge?: string | null;
          card_width?: number | null;
          consent_confirmed?: boolean;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          link_url?: string | null;
          mentor_name: string;
          open_new_window?: boolean;
          photo_layout?: Json | null;
          photo_url?: string | null;
          sort_order?: number;
          title: string;
          title_lines?: Json | null;
          updated_at?: string;
        };
        Update: {
          badge?: string | null;
          card_width?: number | null;
          consent_confirmed?: boolean;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          link_url?: string | null;
          mentor_name?: string;
          open_new_window?: boolean;
          photo_layout?: Json | null;
          photo_url?: string | null;
          sort_order?: number;
          title?: string;
          title_lines?: Json | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      home_section_copy: {
        Row: {
          eyebrow: string | null;
          section_key: string;
          title_main: string;
          title_sub: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          eyebrow?: string | null;
          section_key: string;
          title_main: string;
          title_sub?: string | null;
          updated_at?: string;
        };
        Update: {
          eyebrow?: string | null;
          section_key?: string;
          title_main?: string;
          title_sub?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      home_side_banners: {
        Row: {
          created_at: string;
          display_seconds: number;
          end_date: string | null;
          id: string;
          image_url: string | null;
          is_active: boolean;
          link_url: string | null;
          mobile_image_url: string | null;
          open_new_window: boolean;
          sort_order: number;
          start_date: string | null;
          subtitle: string | null;
          tenant_id: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_seconds?: number;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          link_url?: string | null;
          mobile_image_url?: string | null;
          open_new_window?: boolean;
          sort_order?: number;
          start_date?: string | null;
          subtitle?: string | null;
          tenant_id?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_seconds?: number;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          link_url?: string | null;
          mobile_image_url?: string | null;
          open_new_window?: boolean;
          sort_order?: number;
          start_date?: string | null;
          subtitle?: string | null;
          tenant_id?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "home_side_banners_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      idempotency_keys: {
        Row: {
          created_at: string;
          key: string;
          request_hash: string;
          response_body: Json | null;
          response_status: number | null;
          route: string;
          state: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          key: string;
          request_hash: string;
          response_body?: Json | null;
          response_status?: number | null;
          route: string;
          state?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          key?: string;
          request_hash?: string;
          response_body?: Json | null;
          response_status?: number | null;
          route?: string;
          state?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      identity_verifications: {
        Row: {
          auth_iterators: number | null;
          auth_method: string | null;
          auth_ticket: string | null;
          birth_date: string | null;
          carrier: string | null;
          ci: string | null;
          consumed_at: string | null;
          created_at: string;
          di: string | null;
          error_code: string | null;
          error_message: string | null;
          expires_at: string;
          gender: string | null;
          id: string;
          is_under14: boolean | null;
          mobile: string | null;
          name: string | null;
          nationality: string | null;
          purpose: string;
          request_id: string;
          request_ip: unknown;
          requested_at: string;
          status: string;
          transaction_id: string | null;
          user_id: string | null;
          verified_at: string | null;
          web_transaction_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          auth_iterators?: number | null;
          auth_method?: string | null;
          auth_ticket?: string | null;
          birth_date?: string | null;
          carrier?: string | null;
          ci?: string | null;
          consumed_at?: string | null;
          created_at?: string;
          di?: string | null;
          error_code?: string | null;
          error_message?: string | null;
          expires_at: string;
          gender?: string | null;
          id?: string;
          is_under14?: boolean | null;
          mobile?: string | null;
          name?: string | null;
          nationality?: string | null;
          purpose?: string;
          request_id: string;
          request_ip?: unknown;
          requested_at?: string;
          status?: string;
          transaction_id?: string | null;
          user_id?: string | null;
          verified_at?: string | null;
          web_transaction_id?: string | null;
        };
        Update: {
          auth_iterators?: number | null;
          auth_method?: string | null;
          auth_ticket?: string | null;
          birth_date?: string | null;
          carrier?: string | null;
          ci?: string | null;
          consumed_at?: string | null;
          created_at?: string;
          di?: string | null;
          error_code?: string | null;
          error_message?: string | null;
          expires_at?: string;
          gender?: string | null;
          id?: string;
          is_under14?: boolean | null;
          mobile?: string | null;
          name?: string | null;
          nationality?: string | null;
          purpose?: string;
          request_id?: string;
          request_ip?: unknown;
          requested_at?: string;
          status?: string;
          transaction_id?: string | null;
          user_id?: string | null;
          verified_at?: string | null;
          web_transaction_id?: string | null;
        };
        Relationships: [];
      };
      inquiry_assets: {
        Row: {
          activity_record_id: string | null;
          created_at: string;
          gaps: string[] | null;
          id: string;
          interview_answers: Json | null;
          kind: string;
          oneline_text: string | null;
          position: number;
          profile_id: string;
          reliability: string;
          session_id: string;
        };
        ComputedFields: never;
        Insert: {
          activity_record_id?: string | null;
          created_at?: string;
          gaps?: string[] | null;
          id?: string;
          interview_answers?: Json | null;
          kind: string;
          oneline_text?: string | null;
          position: number;
          profile_id: string;
          reliability: string;
          session_id: string;
        };
        Update: {
          activity_record_id?: string | null;
          created_at?: string;
          gaps?: string[] | null;
          id?: string;
          interview_answers?: Json | null;
          kind?: string;
          oneline_text?: string | null;
          position?: number;
          profile_id?: string;
          reliability?: string;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inquiry_assets_activity_record_id_fkey";
            columns: ["activity_record_id"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_assets_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_assets_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      inquiry_reports: {
        Row: {
          created_at: string;
          id: string;
          label: string | null;
          model: string | null;
          profile_id: string;
          prompt_version: string | null;
          report_type: string;
          score: number | null;
          sections: NonNullable<Json>;
          session_id: string;
          submission_id: string | null;
          topic_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          label?: string | null;
          model?: string | null;
          profile_id: string;
          prompt_version?: string | null;
          report_type: string;
          score?: number | null;
          sections: NonNullable<Json>;
          session_id: string;
          submission_id?: string | null;
          topic_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          label?: string | null;
          model?: string | null;
          profile_id?: string;
          prompt_version?: string | null;
          report_type?: string;
          score?: number | null;
          sections?: NonNullable<Json>;
          session_id?: string;
          submission_id?: string | null;
          topic_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inquiry_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_reports_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_reports_submission_id_fkey";
            columns: ["submission_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_submissions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_reports_topic_id_fkey";
            columns: ["topic_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_topics";
            referencedColumns: ["id"];
          },
        ];
      };
      inquiry_sessions: {
        Row: {
          activity_name: string | null;
          area: string;
          career: string | null;
          completed_at: string | null;
          created_at: string;
          current_step: number;
          design_report_id: string | null;
          evaluation_count: number;
          final_report_id: string | null;
          generation_state: NonNullable<Json>;
          grade_label: string | null;
          growth_report_id: string | null;
          id: string;
          last_activity_at: string;
          latest_evaluation_id: string | null;
          ledger_id: string | null;
          ledger_reversed_at: string | null;
          plan_item_id: string | null;
          profile_id: string;
          reply_pending: boolean;
          selected_topic_id: string | null;
          semester: number | null;
          status: string;
          subject: string | null;
          topic_round_count: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activity_name?: string | null;
          area?: string;
          career?: string | null;
          completed_at?: string | null;
          created_at?: string;
          current_step?: number;
          design_report_id?: string | null;
          evaluation_count?: number;
          final_report_id?: string | null;
          generation_state?: NonNullable<Json>;
          grade_label?: string | null;
          growth_report_id?: string | null;
          id?: string;
          last_activity_at?: string;
          latest_evaluation_id?: string | null;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          plan_item_id?: string | null;
          profile_id: string;
          reply_pending?: boolean;
          selected_topic_id?: string | null;
          semester?: number | null;
          status?: string;
          subject?: string | null;
          topic_round_count?: number;
          updated_at?: string;
        };
        Update: {
          activity_name?: string | null;
          area?: string;
          career?: string | null;
          completed_at?: string | null;
          created_at?: string;
          current_step?: number;
          design_report_id?: string | null;
          evaluation_count?: number;
          final_report_id?: string | null;
          generation_state?: NonNullable<Json>;
          grade_label?: string | null;
          growth_report_id?: string | null;
          id?: string;
          last_activity_at?: string;
          latest_evaluation_id?: string | null;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          plan_item_id?: string | null;
          profile_id?: string;
          reply_pending?: boolean;
          selected_topic_id?: string | null;
          semester?: number | null;
          status?: string;
          subject?: string | null;
          topic_round_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inquiry_sessions_design_report_fk";
            columns: ["design_report_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_final_report_fk";
            columns: ["final_report_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_growth_report_id_fkey";
            columns: ["growth_report_id"];
            isOneToOne: false;
            referencedRelation: "growth_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_latest_evaluation_fk";
            columns: ["latest_evaluation_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_ledger_id_fkey";
            columns: ["ledger_id"];
            isOneToOne: false;
            referencedRelation: "performance_credit_ledger";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_plan_item_id_fkey";
            columns: ["plan_item_id"];
            isOneToOne: false;
            referencedRelation: "growth_plan_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_sessions_selected_topic_fk";
            columns: ["selected_topic_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_topics";
            referencedColumns: ["id"];
          },
        ];
      };
      inquiry_submissions: {
        Row: {
          char_counts: NonNullable<Json>;
          created_at: string;
          id: string;
          is_draft: boolean;
          is_final: boolean;
          profile_id: string;
          revision: number;
          sections: NonNullable<Json>;
          session_id: string;
          submitted_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          char_counts: NonNullable<Json>;
          created_at?: string;
          id?: string;
          is_draft?: boolean;
          is_final?: boolean;
          profile_id: string;
          revision: number;
          sections: NonNullable<Json>;
          session_id: string;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          char_counts?: NonNullable<Json>;
          created_at?: string;
          id?: string;
          is_draft?: boolean;
          is_final?: boolean;
          profile_id?: string;
          revision?: number;
          sections?: NonNullable<Json>;
          session_id?: string;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inquiry_submissions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_submissions_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      inquiry_topics: {
        Row: {
          created_at: string;
          detail: NonNullable<Json>;
          fit: string;
          id: string;
          idx: number;
          link_kind: string;
          linkage_type: string;
          profile_id: string;
          round: number;
          selected: boolean;
          session_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail: NonNullable<Json>;
          fit: string;
          id?: string;
          idx: number;
          link_kind: string;
          linkage_type: string;
          profile_id: string;
          round: number;
          selected?: boolean;
          session_id: string;
        };
        Update: {
          created_at?: string;
          detail?: NonNullable<Json>;
          fit?: string;
          id?: string;
          idx?: number;
          link_kind?: string;
          linkage_type?: string;
          profile_id?: string;
          round?: number;
          selected?: boolean;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inquiry_topics_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inquiry_topics_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "inquiry_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      ip_attempts: {
        Row: {
          attempted_at: string;
          id: number;
          ip: string;
          scope: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          id?: never;
          ip: string;
          scope: string;
        };
        Update: {
          attempted_at?: string;
          id?: never;
          ip?: string;
          scope?: string;
        };
        Relationships: [];
      };
      issued_accounts: {
        Row: {
          profile_id: string;
          temp_expires_at: string;
          temp_password_hash: string | null;
        };
        ComputedFields: never;
        Insert: {
          profile_id: string;
          temp_expires_at: string;
          temp_password_hash?: string | null;
        };
        Update: {
          profile_id?: string;
          temp_expires_at?: string;
          temp_password_hash?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "issued_accounts_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      kakao_links: {
        Row: {
          created_at: string;
          kakao_id: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          kakao_id: number;
          user_id: string;
        };
        Update: {
          created_at?: string;
          kakao_id?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      knowledge_eval_runs: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          knowledge_type: string;
          metrics: NonNullable<Json>;
          mode: string;
          note: string | null;
          params: NonNullable<Json>;
          per_query: NonNullable<Json>;
          query_count: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          knowledge_type: string;
          metrics: NonNullable<Json>;
          mode: string;
          note?: string | null;
          params: NonNullable<Json>;
          per_query: NonNullable<Json>;
          query_count: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          knowledge_type?: string;
          metrics?: NonNullable<Json>;
          mode?: string;
          note?: string | null;
          params?: NonNullable<Json>;
          per_query?: NonNullable<Json>;
          query_count?: number;
        };
        Relationships: [];
      };
      knowledge_golden_queries: {
        Row: {
          assessment_info: string | null;
          career: string | null;
          created_at: string;
          created_by: string | null;
          expected_resource_ids: string[];
          grade: string;
          id: string;
          is_active: boolean;
          knowledge_type: string;
          note: string | null;
          selected_topic: string | null;
          subject: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assessment_info?: string | null;
          career?: string | null;
          created_at?: string;
          created_by?: string | null;
          expected_resource_ids: string[];
          grade: string;
          id?: string;
          is_active?: boolean;
          knowledge_type: string;
          note?: string | null;
          selected_topic?: string | null;
          subject: string;
          updated_at?: string;
        };
        Update: {
          assessment_info?: string | null;
          career?: string | null;
          created_at?: string;
          created_by?: string | null;
          expected_resource_ids?: string[];
          grade?: string;
          id?: string;
          is_active?: boolean;
          knowledge_type?: string;
          note?: string | null;
          selected_topic?: string | null;
          subject?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      learning_diagnosis_options: {
        Row: {
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          label: string | null;
          option_text: string;
          program_ids: string[] | null;
          program_keys: string | null;
          question_id: string | null;
          question_key: string | null;
          sort_order: number | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          label?: string | null;
          option_text: string;
          program_ids?: string[] | null;
          program_keys?: string | null;
          question_id?: string | null;
          question_key?: string | null;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          label?: string | null;
          option_text?: string;
          program_ids?: string[] | null;
          program_keys?: string | null;
          question_id?: string | null;
          question_key?: string | null;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "learning_diagnosis_options_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "learning_diagnosis_questions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "learning_diagnosis_options_question_key_fkey";
            columns: ["question_key"];
            isOneToOne: false;
            referencedRelation: "learning_diagnosis_questions";
            referencedColumns: ["question_key"];
          },
        ];
      };
      learning_diagnosis_programs: {
        Row: {
          badge: string | null;
          created_at: string | null;
          description: string | null;
          icon: string | null;
          id: string;
          is_active: boolean | null;
          payment_button_text: string | null;
          payment_link: string | null;
          primary_button_link: string | null;
          primary_button_text: string | null;
          program_key: string | null;
          secondary_button_link: string | null;
          secondary_button_text: string | null;
          service_button_text: string | null;
          service_link: string | null;
          sort_order: number | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          badge?: string | null;
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          id?: string;
          is_active?: boolean | null;
          payment_button_text?: string | null;
          payment_link?: string | null;
          primary_button_link?: string | null;
          primary_button_text?: string | null;
          program_key?: string | null;
          secondary_button_link?: string | null;
          secondary_button_text?: string | null;
          service_button_text?: string | null;
          service_link?: string | null;
          sort_order?: number | null;
          title: string;
          updated_at?: string | null;
        };
        Update: {
          badge?: string | null;
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          id?: string;
          is_active?: boolean | null;
          payment_button_text?: string | null;
          payment_link?: string | null;
          primary_button_link?: string | null;
          primary_button_text?: string | null;
          program_key?: string | null;
          secondary_button_link?: string | null;
          secondary_button_text?: string | null;
          service_button_text?: string | null;
          service_link?: string | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      learning_diagnosis_questions: {
        Row: {
          created_at: string | null;
          description: string | null;
          id: string;
          input_type: string;
          is_active: boolean | null;
          is_required: boolean | null;
          question_key: string | null;
          sort_order: number | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          input_type?: string;
          is_active?: boolean | null;
          is_required?: boolean | null;
          question_key?: string | null;
          sort_order?: number | null;
          title: string;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          input_type?: string;
          is_active?: boolean | null;
          is_required?: boolean | null;
          question_key?: string | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      learning_diagnosis_v2_survey_copy: {
        Row: {
          copy_key: string;
          copy_value: string;
          id: string;
          label: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          copy_key: string;
          copy_value?: string;
          id?: string;
          label?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          copy_key?: string;
          copy_value?: string;
          id?: string;
          label?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      link_code_lookups: {
        Row: {
          actor_id: string;
          code: string;
          created_at: string;
          found: boolean;
          id: string;
          request_ip: unknown;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          code: string;
          created_at?: string;
          found: boolean;
          id?: string;
          request_ip?: unknown;
        };
        Update: {
          actor_id?: string;
          code?: string;
          created_at?: string;
          found?: boolean;
          id?: string;
          request_ip?: unknown;
        };
        Relationships: [];
      };
      login_attempts: {
        Row: {
          account_hash: string | null;
          failed_count: number;
          identifier_hash: string;
          locked_until: string | null;
          updated_at: string;
          window_started_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_hash?: string | null;
          failed_count?: number;
          identifier_hash: string;
          locked_until?: string | null;
          updated_at?: string;
          window_started_at?: string | null;
        };
        Update: {
          account_hash?: string | null;
          failed_count?: number;
          identifier_hash?: string;
          locked_until?: string | null;
          updated_at?: string;
          window_started_at?: string | null;
        };
        Relationships: [];
      };
      manual_refunds: {
        Row: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        ComputedFields: never;
        Insert: {
          account_parent_named?: boolean;
          adjusted?: boolean;
          amount: number;
          cash_pending_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          grant_ids?: string[] | null;
          id?: never;
          last_toss_reply?: Json | null;
          order_id: string;
          order_item_ids?: number[] | null;
          payer_user_id: string;
          processed_by?: string | null;
          reason: string;
          refund_account?: string | null;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status?: string;
          toss_cancel?: Json | null;
          transfer_proof?: string | null;
          window_key: string;
        };
        Update: {
          account_parent_named?: boolean;
          adjusted?: boolean;
          amount?: number;
          cash_pending_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          grant_ids?: string[] | null;
          id?: never;
          last_toss_reply?: Json | null;
          order_id?: string;
          order_item_ids?: number[] | null;
          payer_user_id?: string;
          processed_by?: string | null;
          reason?: string;
          refund_account?: string | null;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_kind?: string;
          refund_method?: string;
          request_date?: string;
          request_fingerprint?: string;
          status?: string;
          toss_cancel?: Json | null;
          transfer_proof?: string | null;
          window_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "manual_refunds_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "manual_refunds_payer_user_id_fkey";
            columns: ["payer_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "manual_refunds_processed_by_fkey";
            columns: ["processed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      member_consult_logs: {
        Row: {
          consulted_at: string;
          content: string;
          counselor_id: string | null;
          counselor_name: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          member_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          consulted_at: string;
          content: string;
          counselor_id?: string | null;
          counselor_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          member_id: string;
          status: string;
        };
        Update: {
          consulted_at?: string;
          content?: string;
          counselor_id?: string | null;
          counselor_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          member_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_consult_logs_counselor_id_fkey";
            columns: ["counselor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_consult_logs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_consult_logs_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      mentor_applications: {
        Row: {
          admission_history: string;
          admission_year: number;
          agree_ad: boolean;
          agree_identity: boolean;
          agree_marketing: boolean;
          agree_privacy: boolean;
          agree_terms: boolean;
          available_timeslot: string;
          birth_date: string;
          consult_fields: string[];
          consult_grades: string[];
          created_at: string;
          csat_summary: string | null;
          email: string;
          enrollment_status: string;
          exam_results: string;
          final_admission_track: string;
          gender: string | null;
          gpa_average: number | null;
          highschool_name: string;
          highschool_region: string;
          highschool_type: string;
          id: string;
          ineffective_method: string;
          major: string;
          motivation: string;
          name: string;
          phone: string;
          phone_verified_at: string | null;
          proof_file_name: string | null;
          proof_file_path: string;
          request_ip: unknown;
          residence_region: string;
          situation_answer: string;
          status: string;
          strengths: string;
          strongest_field_reason: string;
          tutoring_experience: string | null;
          university: string;
          updated_at: string;
          user_id: string | null;
          weekly_capacity: string;
        };
        ComputedFields: never;
        Insert: {
          admission_history: string;
          admission_year: number;
          agree_ad?: boolean;
          agree_identity?: boolean;
          agree_marketing?: boolean;
          agree_privacy?: boolean;
          agree_terms?: boolean;
          available_timeslot: string;
          birth_date: string;
          consult_fields: string[];
          consult_grades: string[];
          created_at?: string;
          csat_summary?: string | null;
          email: string;
          enrollment_status: string;
          exam_results: string;
          final_admission_track: string;
          gender?: string | null;
          gpa_average?: number | null;
          highschool_name: string;
          highschool_region: string;
          highschool_type: string;
          id?: string;
          ineffective_method: string;
          major: string;
          motivation: string;
          name: string;
          phone: string;
          phone_verified_at?: string | null;
          proof_file_name?: string | null;
          proof_file_path: string;
          request_ip?: unknown;
          residence_region: string;
          situation_answer: string;
          status?: string;
          strengths: string;
          strongest_field_reason: string;
          tutoring_experience?: string | null;
          university: string;
          updated_at?: string;
          user_id?: string | null;
          weekly_capacity: string;
        };
        Update: {
          admission_history?: string;
          admission_year?: number;
          agree_ad?: boolean;
          agree_identity?: boolean;
          agree_marketing?: boolean;
          agree_privacy?: boolean;
          agree_terms?: boolean;
          available_timeslot?: string;
          birth_date?: string;
          consult_fields?: string[];
          consult_grades?: string[];
          created_at?: string;
          csat_summary?: string | null;
          email?: string;
          enrollment_status?: string;
          exam_results?: string;
          final_admission_track?: string;
          gender?: string | null;
          gpa_average?: number | null;
          highschool_name?: string;
          highschool_region?: string;
          highschool_type?: string;
          id?: string;
          ineffective_method?: string;
          major?: string;
          motivation?: string;
          name?: string;
          phone?: string;
          phone_verified_at?: string | null;
          proof_file_name?: string | null;
          proof_file_path?: string;
          request_ip?: unknown;
          residence_region?: string;
          situation_answer?: string;
          status?: string;
          strengths?: string;
          strongest_field_reason?: string;
          tutoring_experience?: string | null;
          university?: string;
          updated_at?: string;
          user_id?: string | null;
          weekly_capacity?: string;
        };
        Relationships: [];
      };
      mentor_apply_copy: {
        Row: {
          copy_key: string;
          copy_value: string;
          id: string;
          label: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          copy_key: string;
          copy_value?: string;
          id?: string;
          label?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          copy_key?: string;
          copy_value?: string;
          id?: string;
          label?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      mentor_apply_faqs: {
        Row: {
          answer: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_notice: boolean;
          question: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          answer?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_notice?: boolean;
          question: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          answer?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_notice?: boolean;
          question?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      notices: {
        Row: {
          attachments: NonNullable<Json>;
          category: string | null;
          content: string | null;
          created_at: string | null;
          file_name: string | null;
          file_url: string | null;
          id: string;
          image_url: string | null;
          image_urls: NonNullable<Json>;
          is_active: boolean | null;
          is_pinned: boolean | null;
          sort_order: number | null;
          title: string;
          updated_at: string | null;
          view_count: number;
        };
        ComputedFields: never;
        Insert: {
          attachments?: NonNullable<Json>;
          category?: string | null;
          content?: string | null;
          created_at?: string | null;
          file_name?: string | null;
          file_url?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          is_pinned?: boolean | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
          view_count?: number;
        };
        Update: {
          attachments?: NonNullable<Json>;
          category?: string | null;
          content?: string | null;
          created_at?: string | null;
          file_name?: string | null;
          file_url?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          is_pinned?: boolean | null;
          sort_order?: number | null;
          title?: string;
          updated_at?: string | null;
          view_count?: number;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          created_at: string;
          entitlement_snapshot: Json | null;
          id: number;
          list_price: number;
          name: string;
          order_id: string;
          price: number;
          product_id: string | null;
          product_slug: string | null;
          quantity: number;
          service_key: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entitlement_snapshot?: Json | null;
          id?: never;
          list_price?: number;
          name: string;
          order_id: string;
          price?: number;
          product_id?: string | null;
          product_slug?: string | null;
          quantity?: number;
          service_key?: string | null;
        };
        Update: {
          created_at?: string;
          entitlement_snapshot?: Json | null;
          id?: never;
          list_price?: number;
          name?: string;
          order_id?: string;
          price?: number;
          product_id?: string | null;
          product_slug?: string | null;
          quantity?: number;
          service_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          amount: number;
          approval_method: string;
          approval_status: string;
          consented_at: string | null;
          consented_by: string | null;
          coupon_id: string | null;
          created_at: string;
          customer_email: string;
          discount_amount: number;
          id: string;
          is_test_payment: boolean;
          list_amount: number;
          method: string | null;
          order_name: string | null;
          paid_at: string | null;
          paid_recorded_at: string | null;
          parent_profile_id: string | null;
          payer_notice_state: string | null;
          payment_key: string | null;
          payment_started_at: string | null;
          raw: Json | null;
          reject_reason: string | null;
          requested_at: string;
          responded_at: string | null;
          status: string;
          student_profile_id: string;
          superseded_by_order_id: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          approval_method?: string;
          approval_status?: string;
          consented_at?: string | null;
          consented_by?: string | null;
          coupon_id?: string | null;
          created_at?: string;
          customer_email: string;
          discount_amount?: number;
          id: string;
          is_test_payment?: boolean;
          list_amount?: number;
          method?: string | null;
          order_name?: string | null;
          paid_at?: string | null;
          paid_recorded_at?: string | null;
          parent_profile_id?: string | null;
          payer_notice_state?: string | null;
          payment_key?: string | null;
          payment_started_at?: string | null;
          raw?: Json | null;
          reject_reason?: string | null;
          requested_at?: string;
          responded_at?: string | null;
          status?: string;
          student_profile_id: string;
          superseded_by_order_id?: string | null;
          user_id: string;
        };
        Update: {
          amount?: number;
          approval_method?: string;
          approval_status?: string;
          consented_at?: string | null;
          consented_by?: string | null;
          coupon_id?: string | null;
          created_at?: string;
          customer_email?: string;
          discount_amount?: number;
          id?: string;
          is_test_payment?: boolean;
          list_amount?: number;
          method?: string | null;
          order_name?: string | null;
          paid_at?: string | null;
          paid_recorded_at?: string | null;
          parent_profile_id?: string | null;
          payer_notice_state?: string | null;
          payment_key?: string | null;
          payment_started_at?: string | null;
          raw?: Json | null;
          reject_reason?: string | null;
          requested_at?: string;
          responded_at?: string | null;
          status?: string;
          student_profile_id?: string;
          superseded_by_order_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "orders_consented_by_fkey";
            columns: ["consented_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupon_wallet_state";
            referencedColumns: ["coupon_id"];
          },
          {
            foreignKeyName: "orders_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_parent_profile_id_fkey";
            columns: ["parent_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_superseded_by_order_id_fkey";
            columns: ["superseded_by_order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      page_contents: {
        Row: {
          body: string | null;
          button_link: string | null;
          button_text: string | null;
          created_at: string | null;
          id: string;
          image_url: string | null;
          image_urls: NonNullable<Json>;
          is_active: boolean | null;
          menu_group: string;
          menu_group_order: number | null;
          menu_label: string;
          slug: string;
          sort_order: number | null;
          subtitle: string | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          body?: string | null;
          button_link?: string | null;
          button_text?: string | null;
          created_at?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          menu_group?: string;
          menu_group_order?: number | null;
          menu_label?: string;
          slug: string;
          sort_order?: number | null;
          subtitle?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Update: {
          body?: string | null;
          button_link?: string | null;
          button_text?: string | null;
          created_at?: string | null;
          id?: string;
          image_url?: string | null;
          image_urls?: NonNullable<Json>;
          is_active?: boolean | null;
          menu_group?: string;
          menu_group_order?: number | null;
          menu_label?: string;
          slug?: string;
          sort_order?: number | null;
          subtitle?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      parent_child_links: {
        Row: {
          created_at: string;
          id: string;
          link_code_id: string | null;
          parent_id: string;
          requested_at: string;
          responded_at: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          status: string;
          student_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          link_code_id?: string | null;
          parent_id: string;
          requested_at?: string;
          responded_at?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          student_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          link_code_id?: string | null;
          parent_id?: string;
          requested_at?: string;
          responded_at?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          student_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parent_child_links_link_code_id_fkey";
            columns: ["link_code_id"];
            isOneToOne: false;
            referencedRelation: "student_link_codes";
            referencedColumns: ["id"];
          },
        ];
      };
      payments: {
        Row: {
          amount: number;
          created_at: string | null;
          id: string;
          order_id: string | null;
          paid_at: string | null;
          payment_id: string;
          payment_provider: string | null;
          program_key: string;
          provider_payment_id: string | null;
          raw_payload: Json | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number;
          created_at?: string | null;
          id: string;
          order_id?: string | null;
          paid_at?: string | null;
          payment_id?: string;
          payment_provider?: string | null;
          program_key: string;
          provider_payment_id?: string | null;
          raw_payload?: Json | null;
          status?: string;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          id?: string;
          order_id?: string | null;
          paid_at?: string | null;
          payment_id?: string;
          payment_provider?: string | null;
          program_key?: string;
          provider_payment_id?: string | null;
          raw_payload?: Json | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payments_id_fkey";
            columns: ["id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_program_key_fkey";
            columns: ["program_key"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["program_key"];
          },
        ];
      };
      performance_attachments: {
        Row: {
          byte_size: number | null;
          cleanup_attempts: number;
          cleanup_last_error_at: string | null;
          created_at: string;
          deleted_at: string | null;
          id: string;
          mime_type: string | null;
          ocr_status: string;
          ocr_text: string | null;
          session_id: string;
          storage_path: string | null;
        };
        ComputedFields: never;
        Insert: {
          byte_size?: number | null;
          cleanup_attempts?: number;
          cleanup_last_error_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          mime_type?: string | null;
          ocr_status?: string;
          ocr_text?: string | null;
          session_id: string;
          storage_path?: string | null;
        };
        Update: {
          byte_size?: number | null;
          cleanup_attempts?: number;
          cleanup_last_error_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          mime_type?: string | null;
          ocr_status?: string;
          ocr_text?: string | null;
          session_id?: string;
          storage_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "performance_attachments_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_attachments_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      performance_credit_ledger: {
        Row: {
          created_at: string;
          delta: number;
          grant_id: string;
          id: string;
          profile_id: string;
          reason: string | null;
          reversal_of: string | null;
          session_id: string | null;
          source_kind: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          delta?: number;
          grant_id: string;
          id?: string;
          profile_id: string;
          reason?: string | null;
          reversal_of?: string | null;
          session_id?: string | null;
          source_kind?: string;
        };
        Update: {
          created_at?: string;
          delta?: number;
          grant_id?: string;
          id?: string;
          profile_id?: string;
          reason?: string | null;
          reversal_of?: string | null;
          session_id?: string | null;
          source_kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_credit_ledger_grant_id_fkey";
            columns: ["grant_id"];
            isOneToOne: false;
            referencedRelation: "program_access_grants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_credit_ledger_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_credit_ledger_reversal_of_fkey";
            columns: ["reversal_of"];
            isOneToOne: false;
            referencedRelation: "performance_credit_ledger";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_credit_ledger_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: true;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_credit_ledger_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: true;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      performance_messages: {
        Row: {
          body: string | null;
          created_at: string;
          id: string;
          kind: string;
          payload: Json | null;
          role: string;
          seq: number;
          session_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          payload?: Json | null;
          role: string;
          seq: number;
          session_id: string;
        };
        Update: {
          body?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          payload?: Json | null;
          role?: string;
          seq?: number;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_messages_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_messages_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      performance_reports: {
        Row: {
          created_at: string;
          id: string;
          model: string | null;
          prompt_version: string | null;
          report_type: string;
          score: number | null;
          sections: NonNullable<Json>;
          session_id: string;
          submission_id: string | null;
          summary: string | null;
          topic_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          model?: string | null;
          prompt_version?: string | null;
          report_type: string;
          score?: number | null;
          sections: NonNullable<Json>;
          session_id: string;
          submission_id?: string | null;
          summary?: string | null;
          topic_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          model?: string | null;
          prompt_version?: string | null;
          report_type?: string;
          score?: number | null;
          sections?: NonNullable<Json>;
          session_id?: string;
          submission_id?: string | null;
          summary?: string | null;
          topic_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_reports_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_reports_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
          {
            foreignKeyName: "performance_reports_submission_id_fkey";
            columns: ["submission_id"];
            isOneToOne: false;
            referencedRelation: "performance_submissions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_reports_topic_id_fkey";
            columns: ["topic_id"];
            isOneToOne: false;
            referencedRelation: "performance_topics";
            referencedColumns: ["id"];
          },
        ];
      };
      performance_session_vectors: {
        Row: {
          career_goal: string | null;
          content_hash: string | null;
          created_at: string;
          embedded_at: string | null;
          embedding: string | null;
          embedding_error: string | null;
          embedding_model: string | null;
          embedding_status: string;
          grade_label: string | null;
          profile_id: string;
          rag_use: boolean;
          search_text: string | null;
          session_id: string;
          subject: string | null;
          subject_group: string | null;
          summary_text: string | null;
          topic_title: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          career_goal?: string | null;
          content_hash?: string | null;
          created_at?: string;
          embedded_at?: string | null;
          embedding?: string | null;
          embedding_error?: string | null;
          embedding_model?: string | null;
          embedding_status?: string;
          grade_label?: string | null;
          profile_id: string;
          rag_use?: boolean;
          search_text?: string | null;
          session_id: string;
          subject?: string | null;
          subject_group?: string | null;
          summary_text?: string | null;
          topic_title?: string | null;
          updated_at?: string;
        };
        Update: {
          career_goal?: string | null;
          content_hash?: string | null;
          created_at?: string;
          embedded_at?: string | null;
          embedding?: string | null;
          embedding_error?: string | null;
          embedding_model?: string | null;
          embedding_status?: string;
          grade_label?: string | null;
          profile_id?: string;
          rag_use?: boolean;
          search_text?: string | null;
          session_id?: string;
          subject?: string | null;
          subject_group?: string | null;
          summary_text?: string | null;
          topic_title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_session_vectors_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_session_vectors_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: true;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_session_vectors_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: true;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      performance_sessions: {
        Row: {
          career_goal: string | null;
          completed_steps: number[];
          created_at: string;
          current_step: number;
          design_attempt_count: number;
          design_generation_count: number;
          evaluation_attempt_count: number;
          evaluation_count: number;
          grade_label: string | null;
          guide_analysis_count: number;
          guide_freetext: string | null;
          guide_input_mode: string | null;
          guide_json: Json | null;
          id: string;
          previous_topic: string | null;
          profile_id: string;
          school_type: string | null;
          selected_topic_id: string | null;
          semester: string | null;
          status: string;
          subject: string | null;
          subject_group: string | null;
          submission_format: string | null;
          submission_schema: Json | null;
          topic_attempt_count: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          career_goal?: string | null;
          completed_steps?: number[];
          created_at?: string;
          current_step?: number;
          design_attempt_count?: number;
          design_generation_count?: number;
          evaluation_attempt_count?: number;
          evaluation_count?: number;
          grade_label?: string | null;
          guide_analysis_count?: number;
          guide_freetext?: string | null;
          guide_input_mode?: string | null;
          guide_json?: Json | null;
          id?: string;
          previous_topic?: string | null;
          profile_id: string;
          school_type?: string | null;
          selected_topic_id?: string | null;
          semester?: string | null;
          status?: string;
          subject?: string | null;
          subject_group?: string | null;
          submission_format?: string | null;
          submission_schema?: Json | null;
          topic_attempt_count?: number;
          updated_at?: string;
        };
        Update: {
          career_goal?: string | null;
          completed_steps?: number[];
          created_at?: string;
          current_step?: number;
          design_attempt_count?: number;
          design_generation_count?: number;
          evaluation_attempt_count?: number;
          evaluation_count?: number;
          grade_label?: string | null;
          guide_analysis_count?: number;
          guide_freetext?: string | null;
          guide_input_mode?: string | null;
          guide_json?: Json | null;
          id?: string;
          previous_topic?: string | null;
          profile_id?: string;
          school_type?: string | null;
          selected_topic_id?: string | null;
          semester?: string | null;
          status?: string;
          subject?: string | null;
          subject_group?: string | null;
          submission_format?: string | null;
          submission_schema?: Json | null;
          topic_attempt_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_sessions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_sessions_selected_topic_id_fkey";
            columns: ["selected_topic_id"];
            isOneToOne: false;
            referencedRelation: "performance_topics";
            referencedColumns: ["id"];
          },
        ];
      };
      performance_submissions: {
        Row: {
          char_counts: Json | null;
          created_at: string;
          fields: NonNullable<Json>;
          finalize_reason: string | null;
          finalized_at: string | null;
          id: string;
          is_draft: boolean;
          is_final: boolean;
          revision: number;
          session_id: string;
          submitted_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          char_counts?: Json | null;
          created_at?: string;
          fields: NonNullable<Json>;
          finalize_reason?: string | null;
          finalized_at?: string | null;
          id?: string;
          is_draft?: boolean;
          is_final?: boolean;
          revision?: number;
          session_id: string;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          char_counts?: Json | null;
          created_at?: string;
          fields?: NonNullable<Json>;
          finalize_reason?: string | null;
          finalized_at?: string | null;
          id?: string;
          is_draft?: boolean;
          is_final?: boolean;
          revision?: number;
          session_id?: string;
          submitted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "performance_submissions_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_submissions_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      performance_topics: {
        Row: {
          created_at: string;
          detail: Json | null;
          id: string;
          idx: number;
          round: number;
          selected: boolean;
          session_id: string;
          subtitle: string | null;
          tags: string[] | null;
          title: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: Json | null;
          id?: string;
          idx: number;
          round?: number;
          selected?: boolean;
          session_id: string;
          subtitle?: string | null;
          tags?: string[] | null;
          title?: string | null;
        };
        Update: {
          created_at?: string;
          detail?: Json | null;
          id?: string;
          idx?: number;
          round?: number;
          selected?: boolean;
          session_id?: string;
          subtitle?: string | null;
          tags?: string[] | null;
          title?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "performance_topics_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "performance_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "performance_topics_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "v_performance_saved_reports";
            referencedColumns: ["session_id"];
          },
        ];
      };
      phone_verifications: {
        Row: {
          attempt_count: number;
          code_hash: string;
          consumed_at: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          phone: string;
          purpose: string;
          request_ip: unknown;
          user_id: string | null;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempt_count?: number;
          code_hash: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at: string;
          id?: string;
          phone: string;
          purpose?: string;
          request_ip?: unknown;
          user_id?: string | null;
          verified_at?: string | null;
        };
        Update: {
          attempt_count?: number;
          code_hash?: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          phone?: string;
          purpose?: string;
          request_ip?: unknown;
          user_id?: string | null;
          verified_at?: string | null;
        };
        Relationships: [];
      };
      popups: {
        Row: {
          content: string | null;
          created_at: string | null;
          end_date: string | null;
          id: string;
          image_url: string | null;
          is_active: boolean | null;
          mobile_image_url: string | null;
          open_new_window: boolean | null;
          sort_order: number | null;
          start_date: string | null;
          target_role: string | null;
          target_site: string;
          title: string;
          updated_at: string | null;
          url: string | null;
        };
        ComputedFields: never;
        Insert: {
          content?: string | null;
          created_at?: string | null;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean | null;
          mobile_image_url?: string | null;
          open_new_window?: boolean | null;
          sort_order?: number | null;
          start_date?: string | null;
          target_role?: string | null;
          target_site?: string;
          title?: string;
          updated_at?: string | null;
          url?: string | null;
        };
        Update: {
          content?: string | null;
          created_at?: string | null;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean | null;
          mobile_image_url?: string | null;
          open_new_window?: boolean | null;
          sort_order?: number | null;
          start_date?: string | null;
          target_role?: string | null;
          target_site?: string;
          title?: string;
          updated_at?: string | null;
          url?: string | null;
        };
        Relationships: [];
      };
      premium_book_pages: {
        Row: {
          created_at: string;
          id: number;
          image_url: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          image_url?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          image_url?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      premium_consult_requests: {
        Row: {
          admin_note: string;
          created_at: string;
          email: string;
          handled_by: string | null;
          id: number;
          message: string;
          name: string;
          phone: string;
          service: string;
          status: string;
          student_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_note?: string;
          created_at?: string;
          email?: string;
          handled_by?: string | null;
          id?: number;
          message?: string;
          name: string;
          phone: string;
          service?: string;
          status?: string;
          student_id?: string | null;
          updated_at?: string;
        };
        Update: {
          admin_note?: string;
          created_at?: string;
          email?: string;
          handled_by?: string | null;
          id?: number;
          message?: string;
          name?: string;
          phone?: string;
          service?: string;
          status?: string;
          student_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "premium_consult_requests_handled_by_fkey";
            columns: ["handled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_consult_requests_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      premium_designations: {
        Row: {
          birth_date: string | null;
          contract_parent_id: string | null;
          created_at: string;
          end_date: string;
          id: string;
          parent_share_consent: boolean;
          phone: string | null;
          prev_class_id: string | null;
          prev_number: number | null;
          prev_tenant_id: string | null;
          released_at: string | null;
          start_date: string;
          student_id: string;
          tenant_id: string;
          time_zone: string;
          under14_consent: boolean;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          birth_date?: string | null;
          contract_parent_id?: string | null;
          created_at?: string;
          end_date: string;
          id?: string;
          parent_share_consent?: boolean;
          phone?: string | null;
          prev_class_id?: string | null;
          prev_number?: number | null;
          prev_tenant_id?: string | null;
          released_at?: string | null;
          start_date: string;
          student_id: string;
          tenant_id: string;
          time_zone: string;
          under14_consent?: boolean;
          updated_at?: string;
          version?: number;
        };
        Update: {
          birth_date?: string | null;
          contract_parent_id?: string | null;
          created_at?: string;
          end_date?: string;
          id?: string;
          parent_share_consent?: boolean;
          phone?: string | null;
          prev_class_id?: string | null;
          prev_number?: number | null;
          prev_tenant_id?: string | null;
          released_at?: string | null;
          start_date?: string;
          student_id?: string;
          tenant_id?: string;
          time_zone?: string;
          under14_consent?: boolean;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "premium_designations_contract_parent_id_fkey";
            columns: ["contract_parent_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_designations_prev_class_id_fkey";
            columns: ["prev_class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_designations_prev_tenant_id_fkey";
            columns: ["prev_tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_designations_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_designations_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      premium_entry_sessions: {
        Row: {
          consultant_id: string;
          end_reason: string | null;
          ended_at: string | null;
          expires_at: string;
          id: string;
          service: string;
          started_at: string;
          student_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          consultant_id: string;
          end_reason?: string | null;
          ended_at?: string | null;
          expires_at: string;
          id?: string;
          service: string;
          started_at?: string;
          student_id: string;
          tenant_id: string;
        };
        Update: {
          consultant_id?: string;
          end_reason?: string | null;
          ended_at?: string | null;
          expires_at?: string;
          id?: string;
          service?: string;
          started_at?: string;
          student_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "premium_entry_sessions_consultant_id_fkey";
            columns: ["consultant_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_entry_sessions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_entry_sessions_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      premium_materials: {
        Row: {
          created_at: string;
          file_name: string;
          format: string;
          hidden_at: string | null;
          id: string;
          item: string | null;
          kind: string;
          round_id: string | null;
          size_bytes: number;
          storage_path: string;
          student_id: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          file_name: string;
          format: string;
          hidden_at?: string | null;
          id?: string;
          item?: string | null;
          kind: string;
          round_id?: string | null;
          size_bytes: number;
          storage_path: string;
          student_id: string;
          uploaded_by?: string | null;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          format?: string;
          hidden_at?: string | null;
          id?: string;
          item?: string | null;
          kind?: string;
          round_id?: string | null;
          size_bytes?: number;
          storage_path?: string;
          student_id?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "premium_materials_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "premium_rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_materials_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_materials_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      premium_notifications: {
        Row: {
          content: string;
          created_at: string;
          designation_id: string;
          event_key: string;
          id: string;
          notification_id: string;
          recipient_id: string;
          student_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          created_at?: string;
          designation_id: string;
          event_key: string;
          id?: string;
          notification_id: string;
          recipient_id: string;
          student_id: string;
        };
        Update: {
          content?: string;
          created_at?: string;
          designation_id?: string;
          event_key?: string;
          id?: string;
          notification_id?: string;
          recipient_id?: string;
          student_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "premium_notifications_designation_id_fkey";
            columns: ["designation_id"];
            isOneToOne: false;
            referencedRelation: "premium_designations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_notifications_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "premium_notifications_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      premium_rounds: {
        Row: {
          created_at: string;
          id: string;
          item: string;
          round: number;
          school_year: number;
          status: string;
          student_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          item: string;
          round: number;
          school_year: number;
          status: string;
          student_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          item?: string;
          round?: number;
          school_year?: number;
          status?: string;
          student_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "premium_rounds_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      product_categories: {
        Row: {
          created_at: string;
          description: string | null;
          key: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          key: string;
          name: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          key?: string;
          name?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          addon_only: boolean;
          badge: string | null;
          base_monthly_price: number | null;
          created_at: string;
          display_ends_on: string | null;
          display_starts_on: string | null;
          duration_months: number | null;
          grant_expires_floor_at: string | null;
          grant_expires_floor_paid_before: string | null;
          id: string;
          is_active: boolean;
          is_orderable: boolean;
          is_recommended: boolean;
          list_price: number;
          name: string;
          org_code: string | null;
          price: number;
          program_key: string | null;
          sale_ends_at: string | null;
          service_desc: string | null;
          service_key: string;
          service_name: string;
          service_sort_order: number;
          session_quota: number | null;
          slug: string;
          sort_order: number;
          tenant_id: string | null;
          validity_days: number | null;
        };
        ComputedFields: never;
        Insert: {
          addon_only?: boolean;
          badge?: string | null;
          base_monthly_price?: number | null;
          created_at?: string;
          display_ends_on?: string | null;
          display_starts_on?: string | null;
          duration_months?: number | null;
          grant_expires_floor_at?: string | null;
          grant_expires_floor_paid_before?: string | null;
          id?: string;
          is_active?: boolean;
          is_orderable?: boolean;
          is_recommended?: boolean;
          list_price: number;
          name: string;
          org_code?: string | null;
          price: number;
          program_key?: string | null;
          sale_ends_at?: string | null;
          service_desc?: string | null;
          service_key: string;
          service_name: string;
          service_sort_order?: number;
          session_quota?: number | null;
          slug: string;
          sort_order?: number;
          tenant_id?: string | null;
          validity_days?: number | null;
        };
        Update: {
          addon_only?: boolean;
          badge?: string | null;
          base_monthly_price?: number | null;
          created_at?: string;
          display_ends_on?: string | null;
          display_starts_on?: string | null;
          duration_months?: number | null;
          grant_expires_floor_at?: string | null;
          grant_expires_floor_paid_before?: string | null;
          id?: string;
          is_active?: boolean;
          is_orderable?: boolean;
          is_recommended?: boolean;
          list_price?: number;
          name?: string;
          org_code?: string | null;
          price?: number;
          program_key?: string | null;
          sale_ends_at?: string | null;
          service_desc?: string | null;
          service_key?: string;
          service_name?: string;
          service_sort_order?: number;
          session_quota?: number | null;
          slug?: string;
          sort_order?: number;
          tenant_id?: string | null;
          validity_days?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_program_key_fkey";
            columns: ["program_key"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["program_key"];
          },
          {
            foreignKeyName: "products_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_login_slots: {
        Row: {
          profile_id: string;
          slot_start: string;
        };
        ComputedFields: never;
        Insert: {
          profile_id: string;
          slot_start: string;
        };
        Update: {
          profile_id?: string;
          slot_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_login_slots_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          address: string | null;
          address_detail: string | null;
          ads_agreed: boolean | null;
          birth_date: string | null;
          created_at: string | null;
          email: string | null;
          gender: string | null;
          guardian_consent: boolean | null;
          guardian_name: string | null;
          guardian_phone: string | null;
          guardian_phone_verified_at: string | null;
          guardian_relation: string | null;
          id: string;
          is_active: boolean | null;
          landline: string | null;
          last_seen_at: string | null;
          marketing_agreed: boolean | null;
          member_category: string | null;
          member_type: string | null;
          memo: string | null;
          name: string | null;
          org_code: string | null;
          payment_terminal_id: string | null;
          phone: string | null;
          privacy_optional_agreed: boolean | null;
          privacy_required_agreed: boolean | null;
          region: string | null;
          role: string;
          school_name: string | null;
          school_type: string | null;
          sms_agreed: boolean | null;
          tenant_id: string | null;
          terms_service_agreed: boolean | null;
          time_zone: string;
          updated_at: string | null;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          address_detail?: string | null;
          ads_agreed?: boolean | null;
          birth_date?: string | null;
          created_at?: string | null;
          email?: string | null;
          gender?: string | null;
          guardian_consent?: boolean | null;
          guardian_name?: string | null;
          guardian_phone?: string | null;
          guardian_phone_verified_at?: string | null;
          guardian_relation?: string | null;
          id: string;
          is_active?: boolean | null;
          landline?: string | null;
          last_seen_at?: string | null;
          marketing_agreed?: boolean | null;
          member_category?: string | null;
          member_type?: string | null;
          memo?: string | null;
          name?: string | null;
          org_code?: string | null;
          payment_terminal_id?: string | null;
          phone?: string | null;
          privacy_optional_agreed?: boolean | null;
          privacy_required_agreed?: boolean | null;
          region?: string | null;
          role?: string;
          school_name?: string | null;
          school_type?: string | null;
          sms_agreed?: boolean | null;
          tenant_id?: string | null;
          terms_service_agreed?: boolean | null;
          time_zone: string;
          updated_at?: string | null;
          username?: string | null;
        };
        Update: {
          address?: string | null;
          address_detail?: string | null;
          ads_agreed?: boolean | null;
          birth_date?: string | null;
          created_at?: string | null;
          email?: string | null;
          gender?: string | null;
          guardian_consent?: boolean | null;
          guardian_name?: string | null;
          guardian_phone?: string | null;
          guardian_phone_verified_at?: string | null;
          guardian_relation?: string | null;
          id?: string;
          is_active?: boolean | null;
          landline?: string | null;
          last_seen_at?: string | null;
          marketing_agreed?: boolean | null;
          member_category?: string | null;
          member_type?: string | null;
          memo?: string | null;
          name?: string | null;
          org_code?: string | null;
          payment_terminal_id?: string | null;
          phone?: string | null;
          privacy_optional_agreed?: boolean | null;
          privacy_required_agreed?: boolean | null;
          region?: string | null;
          role?: string;
          school_name?: string | null;
          school_type?: string | null;
          sms_agreed?: boolean | null;
          tenant_id?: string | null;
          terms_service_agreed?: boolean | null;
          time_zone?: string;
          updated_at?: string | null;
          username?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      program_access: {
        Row: {
          access_expires_at: string | null;
          access_started_at: string | null;
          access_status: string;
          created_at: string | null;
          expires_at: string | null;
          id: string;
          memo: string | null;
          meta: Json | null;
          paid_amount: number | null;
          paid_at: string | null;
          payment_status: string;
          profile_id: string | null;
          program_key: string;
          starts_at: string | null;
          updated_at: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          access_expires_at?: string | null;
          access_started_at?: string | null;
          access_status?: string;
          created_at?: string | null;
          expires_at?: string | null;
          id: string;
          memo?: string | null;
          meta?: Json | null;
          paid_amount?: number | null;
          paid_at?: string | null;
          payment_status?: string;
          profile_id?: string | null;
          program_key: string;
          starts_at?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Update: {
          access_expires_at?: string | null;
          access_started_at?: string | null;
          access_status?: string;
          created_at?: string | null;
          expires_at?: string | null;
          id?: string;
          memo?: string | null;
          meta?: Json | null;
          paid_amount?: number | null;
          paid_at?: string | null;
          payment_status?: string;
          profile_id?: string | null;
          program_key?: string;
          starts_at?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "program_access_id_fkey";
            columns: ["id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_access_program_key_fkey";
            columns: ["program_key"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["program_key"];
          },
        ];
      };
      program_access_grants: {
        Row: {
          created_at: string;
          expires_at: string | null;
          first_accessed_at: string | null;
          granted_by: string;
          granted_by_actor: string | null;
          granted_months: number | null;
          granted_sessions: number | null;
          id: string;
          memo: string | null;
          order_id: string | null;
          order_item_id: number | null;
          paid_amount: number;
          period_ends_at: string | null;
          product_id: string | null;
          product_slug: string | null;
          profile_id: string;
          program_key: string;
          revoke_reason: string | null;
          revoked_at: string | null;
          start_deadline_at: string | null;
          starts_at: string;
          updated_at: string;
          validity_days: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at?: string | null;
          first_accessed_at?: string | null;
          granted_by: string;
          granted_by_actor?: string | null;
          granted_months?: number | null;
          granted_sessions?: number | null;
          id?: string;
          memo?: string | null;
          order_id?: string | null;
          order_item_id?: number | null;
          paid_amount?: number;
          period_ends_at?: string | null;
          product_id?: string | null;
          product_slug?: string | null;
          profile_id: string;
          program_key: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          start_deadline_at?: string | null;
          starts_at: string;
          updated_at?: string;
          validity_days?: number | null;
        };
        Update: {
          created_at?: string;
          expires_at?: string | null;
          first_accessed_at?: string | null;
          granted_by?: string;
          granted_by_actor?: string | null;
          granted_months?: number | null;
          granted_sessions?: number | null;
          id?: string;
          memo?: string | null;
          order_id?: string | null;
          order_item_id?: number | null;
          paid_amount?: number;
          period_ends_at?: string | null;
          product_id?: string | null;
          product_slug?: string | null;
          profile_id?: string;
          program_key?: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          start_deadline_at?: string | null;
          starts_at?: string;
          updated_at?: string;
          validity_days?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "program_access_grants_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_access_grants_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "program_access_grants_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_pending_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "program_access_grants_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_access_grants_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_access_grants_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_access_grants_program_key_fkey";
            columns: ["program_key"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["program_key"];
          },
        ];
      };
      program_categories: {
        Row: {
          created_at: string | null;
          description: string | null;
          icon: string | null;
          icon_image_url: string | null;
          id: string;
          is_active: boolean | null;
          is_premium: boolean;
          link: string | null;
          name: string;
          sort_order: number | null;
          tenant_id: string | null;
          tenant_ids: string[] | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          icon_image_url?: string | null;
          id?: string;
          is_active?: boolean | null;
          is_premium?: boolean;
          link?: string | null;
          name?: string;
          sort_order?: number | null;
          tenant_id?: string | null;
          tenant_ids?: string[] | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          icon_image_url?: string | null;
          id?: string;
          is_active?: boolean | null;
          is_premium?: boolean;
          link?: string | null;
          name?: string;
          sort_order?: number | null;
          tenant_id?: string | null;
          tenant_ids?: string[] | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "program_categories_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      programs: {
        Row: {
          app_url: string | null;
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          program_key: string;
          sort_order: number | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          app_url?: string | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          program_key: string;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Update: {
          app_url?: string | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          program_key?: string;
          sort_order?: number | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      proxy_sessions: {
        Row: {
          admin_profile_id: string;
          end_reason: string | null;
          ended_at: string | null;
          expires_at: string;
          id: string;
          reason: string;
          started_at: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_profile_id: string;
          end_reason?: string | null;
          ended_at?: string | null;
          expires_at: string;
          id?: string;
          reason: string;
          started_at?: string;
          tenant_id: string;
        };
        Update: {
          admin_profile_id?: string;
          end_reason?: string | null;
          ended_at?: string | null;
          expires_at?: string;
          id?: string;
          reason?: string;
          started_at?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "proxy_sessions_admin_profile_id_fkey";
            columns: ["admin_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxy_sessions_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      qa_accounts: {
        Row: {
          created_at: string;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          profile_id: string;
        };
        Update: {
          created_at?: string;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qa_accounts_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      qna_attachments: {
        Row: {
          byte_size: number;
          created_at: string;
          detached_at: string | null;
          discarded_at: string | null;
          id: string;
          mime: string;
          original_name: string;
          owner_id: string | null;
          path: string;
          post_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          created_at?: string;
          detached_at?: string | null;
          discarded_at?: string | null;
          id?: string;
          mime: string;
          original_name: string;
          owner_id?: string | null;
          path: string;
          post_id?: string | null;
        };
        Update: {
          byte_size?: number;
          created_at?: string;
          detached_at?: string | null;
          discarded_at?: string | null;
          id?: string;
          mime?: string;
          original_name?: string;
          owner_id?: string | null;
          path?: string;
          post_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "qna_attachments_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qna_attachments_post_id_fkey";
            columns: ["post_id"];
            isOneToOne: false;
            referencedRelation: "qna_posts";
            referencedColumns: ["id"];
          },
        ];
      };
      qna_posts: {
        Row: {
          admin_memo: string | null;
          answer_body: string | null;
          answered_at: string | null;
          answered_by: string | null;
          assignee_id: string | null;
          author_id: string | null;
          author_name: string;
          author_org: string | null;
          body: string;
          contact_name: string | null;
          created_at: string;
          deleted_at: string | null;
          expected_users: number | null;
          hidden_at: string | null;
          hidden_by: string | null;
          id: string;
          is_secret: boolean;
          kind: string;
          number: number;
          org_name: string | null;
          org_type: string | null;
          original_body: string | null;
          original_title: string | null;
          redacted_at: string | null;
          redacted_by: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_memo?: string | null;
          answer_body?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          assignee_id?: string | null;
          author_id?: string | null;
          author_name: string;
          author_org?: string | null;
          body: string;
          contact_name?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          expected_users?: number | null;
          hidden_at?: string | null;
          hidden_by?: string | null;
          id?: string;
          is_secret: boolean;
          kind: string;
          number?: never;
          org_name?: string | null;
          org_type?: string | null;
          original_body?: string | null;
          original_title?: string | null;
          redacted_at?: string | null;
          redacted_by?: string | null;
          status: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          admin_memo?: string | null;
          answer_body?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          assignee_id?: string | null;
          author_id?: string | null;
          author_name?: string;
          author_org?: string | null;
          body?: string;
          contact_name?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          expected_users?: number | null;
          hidden_at?: string | null;
          hidden_by?: string | null;
          id?: string;
          is_secret?: boolean;
          kind?: string;
          number?: never;
          org_name?: string | null;
          org_type?: string | null;
          original_body?: string | null;
          original_title?: string | null;
          redacted_at?: string | null;
          redacted_by?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qna_posts_answered_by_fkey";
            columns: ["answered_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qna_posts_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qna_posts_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qna_posts_hidden_by_fkey";
            columns: ["hidden_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qna_posts_redacted_by_fkey";
            columns: ["redacted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      refund_ledger_corrections: {
        Row: {
          account_parent_named: boolean;
          amount: number;
          corrected_by: string | null;
          created_at: string;
          id: number;
          order_id: string;
          original_admin_memo: string | null;
          original_processed_at: string;
          original_processed_by: string | null;
          original_reason: string | null;
          original_request_date: string | null;
          payer_user_id: string | null;
          program_name: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          service_key: string | null;
          source: string;
          source_id: number;
          student_profile_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_parent_named?: boolean;
          amount: number;
          corrected_by?: string | null;
          created_at?: string;
          id?: never;
          order_id: string;
          original_admin_memo?: string | null;
          original_processed_at: string;
          original_processed_by?: string | null;
          original_reason?: string | null;
          original_request_date?: string | null;
          payer_user_id?: string | null;
          program_name?: string | null;
          reason: string;
          refund_account?: string | null;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_method?: string | null;
          service_key?: string | null;
          source: string;
          source_id: number;
          student_profile_id?: string | null;
        };
        Update: {
          account_parent_named?: boolean;
          amount?: number;
          corrected_by?: string | null;
          created_at?: string;
          id?: never;
          order_id?: string;
          original_admin_memo?: string | null;
          original_processed_at?: string;
          original_processed_by?: string | null;
          original_reason?: string | null;
          original_request_date?: string | null;
          payer_user_id?: string | null;
          program_name?: string | null;
          reason?: string;
          refund_account?: string | null;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_method?: string | null;
          service_key?: string | null;
          source?: string;
          source_id?: number;
          student_profile_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "refund_ledger_corrections_corrected_by_fkey";
            columns: ["corrected_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_ledger_corrections_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_ledger_corrections_original_processed_by_fkey";
            columns: ["original_processed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_ledger_corrections_payer_user_id_fkey";
            columns: ["payer_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_ledger_corrections_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      refund_requests: {
        Row: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          account_parent_named?: boolean;
          adjust_reason?: string | null;
          admin_memo?: string | null;
          amount?: number;
          approval_reject_reason?: string | null;
          approval_responded_at?: string | null;
          approval_status: string;
          bundle_return_amount?: number | null;
          card_bill_paid_on?: string | null;
          card_cancel_refused_at?: string | null;
          card_sent_amount?: number | null;
          cash_pending_at?: string | null;
          company_fault?: boolean;
          completed_at?: string | null;
          coupon_restored_at?: string | null;
          created_at?: string;
          created_by_system?: boolean;
          gross_amount?: number | null;
          id?: never;
          late_compensation?: Json | null;
          needs_review?: boolean;
          order_id: string;
          order_item_id?: number | null;
          order_item_ids?: number[] | null;
          order_name?: string | null;
          parent_profile_id?: string | null;
          policy_code?: string | null;
          processed_by?: string | null;
          quote?: Json | null;
          quoted_amount?: number | null;
          reason?: string | null;
          refund_account?: string | null;
          refund_account_rejected_at?: string | null;
          refund_account_rejections?: number;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_method?: string | null;
          reject_reason?: string | null;
          requested_by: string;
          status?: string;
          student_profile_id: string;
          terms_version?: string;
          toss_cancel?: Json | null;
          transfer_proof?: string | null;
          user_id: string;
          within_withdrawal?: boolean | null;
        };
        Update: {
          account_parent_named?: boolean;
          adjust_reason?: string | null;
          admin_memo?: string | null;
          amount?: number;
          approval_reject_reason?: string | null;
          approval_responded_at?: string | null;
          approval_status?: string;
          bundle_return_amount?: number | null;
          card_bill_paid_on?: string | null;
          card_cancel_refused_at?: string | null;
          card_sent_amount?: number | null;
          cash_pending_at?: string | null;
          company_fault?: boolean;
          completed_at?: string | null;
          coupon_restored_at?: string | null;
          created_at?: string;
          created_by_system?: boolean;
          gross_amount?: number | null;
          id?: never;
          late_compensation?: Json | null;
          needs_review?: boolean;
          order_id?: string;
          order_item_id?: number | null;
          order_item_ids?: number[] | null;
          order_name?: string | null;
          parent_profile_id?: string | null;
          policy_code?: string | null;
          processed_by?: string | null;
          quote?: Json | null;
          quoted_amount?: number | null;
          reason?: string | null;
          refund_account?: string | null;
          refund_account_rejected_at?: string | null;
          refund_account_rejections?: number;
          refund_bank?: string | null;
          refund_holder?: string | null;
          refund_method?: string | null;
          reject_reason?: string | null;
          requested_by?: string;
          status?: string;
          student_profile_id?: string;
          terms_version?: string;
          toss_cancel?: Json | null;
          transfer_proof?: string | null;
          user_id?: string;
          within_withdrawal?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "refund_requests_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_pending_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_parent_profile_id_fkey";
            columns: ["parent_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_processed_by_fkey";
            columns: ["processed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reviews: {
        Row: {
          content: string;
          created_at: string | null;
          id: number;
          is_active: boolean | null;
          school_result: string | null;
          sort_order: number | null;
          student_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          created_at?: string | null;
          id?: number;
          is_active?: boolean | null;
          school_result?: string | null;
          sort_order?: number | null;
          student_name?: string | null;
        };
        Update: {
          content?: string;
          created_at?: string | null;
          id?: number;
          is_active?: boolean | null;
          school_result?: string | null;
          sort_order?: number | null;
          student_name?: string | null;
        };
        Relationships: [];
      };
      roster_pending_students: {
        Row: {
          class_id: string;
          created_at: string;
          created_by: string | null;
          grade: string | null;
          id: string;
          name: string;
          number: number | null;
          school_year: number;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          class_id: string;
          created_at?: string;
          created_by?: string | null;
          grade?: string | null;
          id?: string;
          name: string;
          number?: number | null;
          school_year: number;
          tenant_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          created_by?: string | null;
          grade?: string | null;
          id?: string;
          name?: string;
          number?: number | null;
          school_year?: number;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "roster_pending_students_class_tenant_year_fkey";
            columns: ["class_id", "tenant_id", "school_year"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id", "tenant_id", "school_year"];
          },
          {
            foreignKeyName: "roster_pending_students_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_adjustments: {
        Row: {
          adjust_type: string;
          after_discount: number;
          after_list: number;
          after_paid: number;
          before_discount: number;
          before_list: number;
          before_paid: number;
          created_at: string;
          created_by: string;
          detail: string;
          id: number;
          order_id: string;
          order_item_id: number;
          processor_name: string;
        };
        ComputedFields: never;
        Insert: {
          adjust_type: string;
          after_discount: number;
          after_list: number;
          after_paid: number;
          before_discount: number;
          before_list: number;
          before_paid: number;
          created_at: string;
          created_by: string;
          detail: string;
          id?: never;
          order_id: string;
          order_item_id: number;
          processor_name: string;
        };
        Update: {
          adjust_type?: string;
          after_discount?: number;
          after_list?: number;
          after_paid?: number;
          before_discount?: number;
          before_list?: number;
          before_paid?: number;
          created_at?: string;
          created_by?: string;
          detail?: string;
          id?: never;
          order_id?: string;
          order_item_id?: number;
          processor_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_adjustments_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_adjustments_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "sale_adjustments_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_pending_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "sale_adjustments_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_cancellations: {
        Row: {
          amount: number;
          cancel_type: string;
          created_at: string;
          created_by: string;
          detail: string;
          order_id: string;
          processor_name: string;
          refund_request_id: number | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancel_type: string;
          created_at: string;
          created_by: string;
          detail: string;
          order_id: string;
          processor_name: string;
          refund_request_id?: number | null;
        };
        Update: {
          amount?: number;
          cancel_type?: string;
          created_at?: string;
          created_by?: string;
          detail?: string;
          order_id?: string;
          processor_name?: string;
          refund_request_id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "sale_cancellations_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: true;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_cancellations_refund_request_id_fkey";
            columns: ["refund_request_id"];
            isOneToOne: false;
            referencedRelation: "admin_refund_request_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_cancellations_refund_request_id_fkey";
            columns: ["refund_request_id"];
            isOneToOne: false;
            referencedRelation: "refund_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_manual_logs: {
        Row: {
          belongs_to: string | null;
          confirmed: boolean;
          created_at: string;
          id: string;
          included: boolean;
          ocr: boolean;
          session_id: string;
          text: string;
          updated_at: string;
          written_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          belongs_to?: string | null;
          confirmed?: boolean;
          created_at?: string;
          id?: string;
          included?: boolean;
          ocr?: boolean;
          session_id: string;
          text: string;
          updated_at?: string;
          written_at?: string | null;
        };
        Update: {
          belongs_to?: string | null;
          confirmed?: boolean;
          created_at?: string;
          id?: string;
          included?: boolean;
          ocr?: boolean;
          session_id?: string;
          text?: string;
          updated_at?: string;
          written_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_manual_logs_belongs_to_fkey";
            columns: ["belongs_to"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_manual_logs_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "selfeval_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_record_links: {
        Row: {
          confirmed: boolean;
          created_at: string;
          deleted: boolean;
          from_record_id: string;
          id: string;
          link_type: string;
          note: string | null;
          quote_from: string | null;
          quote_to: string | null;
          session_id: string;
          source: string;
          strength: string;
          to_record_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          confirmed?: boolean;
          created_at?: string;
          deleted?: boolean;
          from_record_id: string;
          id?: string;
          link_type: string;
          note?: string | null;
          quote_from?: string | null;
          quote_to?: string | null;
          session_id: string;
          source: string;
          strength: string;
          to_record_id: string;
          updated_at?: string;
        };
        Update: {
          confirmed?: boolean;
          created_at?: string;
          deleted?: boolean;
          from_record_id?: string;
          id?: string;
          link_type?: string;
          note?: string | null;
          quote_from?: string | null;
          quote_to?: string | null;
          session_id?: string;
          source?: string;
          strength?: string;
          to_record_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_record_links_from_record_id_fkey";
            columns: ["from_record_id"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_record_links_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "selfeval_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_record_links_to_record_id_fkey";
            columns: ["to_record_id"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_report_views: {
        Row: {
          attempts: number;
          built_at: string;
          claimed_at: string | null;
          final_revision: number;
          payload: NonNullable<Json>;
          session_id: string;
          status: string;
          tag_map: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          built_at?: string;
          claimed_at?: string | null;
          final_revision: number;
          payload?: NonNullable<Json>;
          session_id: string;
          status: string;
          tag_map?: NonNullable<Json>;
        };
        Update: {
          attempts?: number;
          built_at?: string;
          claimed_at?: string | null;
          final_revision?: number;
          payload?: NonNullable<Json>;
          session_id?: string;
          status?: string;
          tag_map?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_report_views_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: true;
            referencedRelation: "selfeval_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_reports: {
        Row: {
          char_count: Json | null;
          created_at: string;
          id: string;
          mandatory_fixes: Json | null;
          profile_id: string;
          report_type: string;
          revision: number;
          score: number | null;
          sections: NonNullable<Json>;
          session_id: string;
        };
        ComputedFields: never;
        Insert: {
          char_count?: Json | null;
          created_at?: string;
          id?: string;
          mandatory_fixes?: Json | null;
          profile_id: string;
          report_type: string;
          revision: number;
          score?: number | null;
          sections: NonNullable<Json>;
          session_id: string;
        };
        Update: {
          char_count?: Json | null;
          created_at?: string;
          id?: string;
          mandatory_fixes?: Json | null;
          profile_id?: string;
          report_type?: string;
          revision?: number;
          score?: number | null;
          sections?: NonNullable<Json>;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_reports_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_reports_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "selfeval_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_session_activities: {
        Row: {
          activity_record_id: string;
          analysis: Json | null;
          analysis_source: string | null;
          created_at: string;
          fit_reasons: Json | null;
          fit_score: number | null;
          id: string;
          profile_id: string;
          role: string;
          session_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activity_record_id: string;
          analysis?: Json | null;
          analysis_source?: string | null;
          created_at?: string;
          fit_reasons?: Json | null;
          fit_score?: number | null;
          id?: string;
          profile_id: string;
          role: string;
          session_id: string;
          updated_at?: string;
        };
        Update: {
          activity_record_id?: string;
          analysis?: Json | null;
          analysis_source?: string | null;
          created_at?: string;
          fit_reasons?: Json | null;
          fit_score?: number | null;
          id?: string;
          profile_id?: string;
          role?: string;
          session_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_session_activities_activity_record_id_fkey";
            columns: ["activity_record_id"];
            isOneToOne: false;
            referencedRelation: "activity_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_session_activities_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_session_activities_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "selfeval_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      selfeval_sessions: {
        Row: {
          academic_year: number | null;
          activity_name: string | null;
          area: string | null;
          career: NonNullable<Json>;
          completed_at: string | null;
          created_at: string;
          current_step: number;
          grade_label: string | null;
          growth_applied: boolean;
          growth_report_id: string | null;
          growth_snapshot: Json | null;
          id: string;
          last_activity_at: string;
          ledger_id: string | null;
          ledger_reversed_at: string | null;
          plan_item_id: string | null;
          profile_id: string;
          regenerate_count: number;
          reply_pending: Json | null;
          school_prompt: string | null;
          semester: number | null;
          status: string;
          step_state: NonNullable<Json>;
          subject: string | null;
          target_chars: number | null;
          target_chars_mode: string;
          teacher_note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          academic_year?: number | null;
          activity_name?: string | null;
          area?: string | null;
          career?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          current_step?: number;
          grade_label?: string | null;
          growth_applied?: boolean;
          growth_report_id?: string | null;
          growth_snapshot?: Json | null;
          id?: string;
          last_activity_at?: string;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          plan_item_id?: string | null;
          profile_id: string;
          regenerate_count?: number;
          reply_pending?: Json | null;
          school_prompt?: string | null;
          semester?: number | null;
          status?: string;
          step_state?: NonNullable<Json>;
          subject?: string | null;
          target_chars?: number | null;
          target_chars_mode?: string;
          teacher_note?: string | null;
          updated_at?: string;
        };
        Update: {
          academic_year?: number | null;
          activity_name?: string | null;
          area?: string | null;
          career?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          current_step?: number;
          grade_label?: string | null;
          growth_applied?: boolean;
          growth_report_id?: string | null;
          growth_snapshot?: Json | null;
          id?: string;
          last_activity_at?: string;
          ledger_id?: string | null;
          ledger_reversed_at?: string | null;
          plan_item_id?: string | null;
          profile_id?: string;
          regenerate_count?: number;
          reply_pending?: Json | null;
          school_prompt?: string | null;
          semester?: number | null;
          status?: string;
          step_state?: NonNullable<Json>;
          subject?: string | null;
          target_chars?: number | null;
          target_chars_mode?: string;
          teacher_note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "selfeval_sessions_growth_report_id_fkey";
            columns: ["growth_report_id"];
            isOneToOne: false;
            referencedRelation: "growth_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_sessions_ledger_id_fkey";
            columns: ["ledger_id"];
            isOneToOne: false;
            referencedRelation: "performance_credit_ledger";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_sessions_plan_item_id_fkey";
            columns: ["plan_item_id"];
            isOneToOne: false;
            referencedRelation: "growth_plan_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "selfeval_sessions_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      services: {
        Row: {
          created_at: string | null;
          description: string | null;
          icon: string | null;
          id: number;
          is_active: boolean | null;
          link: string | null;
          slug: string;
          sort_order: number | null;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          id?: number;
          is_active?: boolean | null;
          link?: string | null;
          slug: string;
          sort_order?: number | null;
          title: string;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          icon?: string | null;
          id?: number;
          is_active?: boolean | null;
          link?: string | null;
          slug?: string;
          sort_order?: number | null;
          title?: string;
        };
        Relationships: [];
      };
      settlement_closings: {
        Row: {
          closed_at: string;
          closed_by: string | null;
          discount_amount: number;
          net_amount: number;
          paid_amount: number;
          refund_amount: number;
          sale_amount: number;
          settlement_date: string;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string;
          closed_by?: string | null;
          discount_amount: number;
          net_amount: number;
          paid_amount: number;
          refund_amount: number;
          sale_amount: number;
          settlement_date: string;
        };
        Update: {
          closed_at?: string;
          closed_by?: string | null;
          discount_amount?: number;
          net_amount?: number;
          paid_amount?: number;
          refund_amount?: number;
          sale_amount?: number;
          settlement_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "settlement_closings_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      special_highschool_acceptance_rates: {
        Row: {
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          rate: number;
          sort_order: number | null;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          rate?: number;
          sort_order?: number | null;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          rate?: number;
          sort_order?: number | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      special_highschool_cases: {
        Row: {
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          middle_school: string;
          result_label: string;
          school_name: string;
          school_type: string;
          sort_order: number | null;
          student_name: string;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          middle_school?: string;
          result_label?: string;
          school_name: string;
          school_type: string;
          sort_order?: number | null;
          student_name: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          middle_school?: string;
          result_label?: string;
          school_name?: string;
          school_type?: string;
          sort_order?: number | null;
          student_name?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      sso_tickets: {
        Row: {
          created_at: string;
          expires_at: string;
          issued_at: string;
          service_key: string;
          ticket_hash: string;
          ticket_id: string;
          used_at: string | null;
          used_by_service: string | null;
          user_name: string | null;
          winning_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at: string;
          issued_at: string;
          service_key: string;
          ticket_hash: string;
          ticket_id: string;
          used_at?: string | null;
          used_by_service?: string | null;
          user_name?: string | null;
          winning_user_id: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          issued_at?: string;
          service_key?: string;
          ticket_hash?: string;
          ticket_id?: string;
          used_at?: string | null;
          used_by_service?: string | null;
          user_name?: string | null;
          winning_user_id?: string;
        };
        Relationships: [];
      };
      student_enrollments: {
        Row: {
          class_id: string | null;
          grade: string | null;
          graduated_at: string | null;
          id: string;
          needs_confirm: boolean;
          number: number | null;
          school_year: number;
          status: string;
          student_id: string;
          tenant_id: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          class_id?: string | null;
          grade?: string | null;
          graduated_at?: string | null;
          id?: string;
          needs_confirm?: boolean;
          number?: number | null;
          school_year: number;
          status?: string;
          student_id: string;
          tenant_id: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          class_id?: string | null;
          grade?: string | null;
          graduated_at?: string | null;
          id?: string;
          needs_confirm?: boolean;
          number?: number | null;
          school_year?: number;
          status?: string;
          student_id?: string;
          tenant_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "student_enrollments_class_tenant_year_fkey";
            columns: ["class_id", "tenant_id", "school_year"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id", "tenant_id", "school_year"];
          },
          {
            foreignKeyName: "student_enrollments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_enrollments_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      student_extra_classes: {
        Row: {
          class_id: string;
          created_at: string;
          created_by: string;
          school_year: number;
          student_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          class_id: string;
          created_at?: string;
          created_by: string;
          school_year: number;
          student_id: string;
          tenant_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          created_by?: string;
          school_year?: number;
          student_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_extra_classes_class_tenant_year_fkey";
            columns: ["class_id", "tenant_id", "school_year"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id", "tenant_id", "school_year"];
          },
          {
            foreignKeyName: "student_extra_classes_enrollment_fkey";
            columns: ["student_id", "school_year"];
            isOneToOne: false;
            referencedRelation: "student_enrollments";
            referencedColumns: ["student_id", "school_year"];
          },
          {
            foreignKeyName: "student_extra_classes_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      student_flags: {
        Row: {
          created_at: string;
          flagged_teacher_id: string | null;
          student_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          flagged_teacher_id?: string | null;
          student_id: string;
          tenant_id: string;
        };
        Update: {
          created_at?: string;
          flagged_teacher_id?: string | null;
          student_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_flags_flagged_teacher_id_fkey";
            columns: ["flagged_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_flags_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_flags_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      student_link_codes: {
        Row: {
          code: string;
          created_at: string;
          deactivated_at: string | null;
          id: string;
          is_active: boolean;
          issued_at: string;
          student_id: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          deactivated_at?: string | null;
          id?: string;
          is_active?: boolean;
          issued_at?: string;
          student_id: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          deactivated_at?: string | null;
          id?: string;
          is_active?: boolean;
          issued_at?: string;
          student_id?: string;
        };
        Relationships: [];
      };
      student_profiles: {
        Row: {
          admission_year: number | null;
          career: string | null;
          created_at: string;
          department: string | null;
          grade: string | null;
          profile_id: string;
          school_type: string | null;
          semester: number | null;
          service_tier: string | null;
          universities: string[];
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          admission_year?: number | null;
          career?: string | null;
          created_at?: string;
          department?: string | null;
          grade?: string | null;
          profile_id: string;
          school_type?: string | null;
          semester?: number | null;
          service_tier?: string | null;
          universities?: string[];
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          admission_year?: number | null;
          career?: string | null;
          created_at?: string;
          department?: string | null;
          grade?: string | null;
          profile_id?: string;
          school_type?: string | null;
          semester?: number | null;
          service_tier?: string | null;
          universities?: string[];
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "student_profiles_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_profiles_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_usage_overrides: {
        Row: {
          monthly_limit: number | null;
          profile_id: string;
          program_key: string;
          term_limit: number | null;
          updated_at: string;
          updated_by: string;
        };
        ComputedFields: never;
        Insert: {
          monthly_limit?: number | null;
          profile_id: string;
          program_key: string;
          term_limit?: number | null;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          monthly_limit?: number | null;
          profile_id?: string;
          program_key?: string;
          term_limit?: number | null;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_usage_overrides_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_class_assignments: {
        Row: {
          class_id: string;
          created_at: string;
          created_by: string | null;
          is_primary: boolean;
          teacher_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          class_id: string;
          created_at?: string;
          created_by?: string | null;
          is_primary?: boolean;
          teacher_id: string;
          tenant_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          created_by?: string | null;
          is_primary?: boolean;
          teacher_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_class_assignments_class_id_tenant_id_fkey";
            columns: ["class_id", "tenant_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id", "tenant_id"];
          },
          {
            foreignKeyName: "teacher_class_assignments_teacher_id_tenant_id_fkey";
            columns: ["teacher_id", "tenant_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id", "tenant_id"];
          },
        ];
      };
      teacher_import_runs: {
        Row: {
          account_count: number;
          actor_profile_id: string | null;
          chunk_index: number;
          claimed_at: string;
          created_at: string;
          created_count: number;
          error_count: number;
          finished_at: string | null;
          id: string;
          payload_hash: string;
          proxy_session_id: string | null;
          request_id: string;
          row_results: NonNullable<Json>;
          tenant_id: string;
          total_rows: number;
          updated_count: number;
        };
        ComputedFields: never;
        Insert: {
          account_count?: number;
          actor_profile_id?: string | null;
          chunk_index: number;
          claimed_at?: string;
          created_at?: string;
          created_count?: number;
          error_count?: number;
          finished_at?: string | null;
          id?: string;
          payload_hash: string;
          proxy_session_id?: string | null;
          request_id: string;
          row_results?: NonNullable<Json>;
          tenant_id: string;
          total_rows?: number;
          updated_count?: number;
        };
        Update: {
          account_count?: number;
          actor_profile_id?: string | null;
          chunk_index?: number;
          claimed_at?: string;
          created_at?: string;
          created_count?: number;
          error_count?: number;
          finished_at?: string | null;
          id?: string;
          payload_hash?: string;
          proxy_session_id?: string | null;
          request_id?: string;
          row_results?: NonNullable<Json>;
          tenant_id?: string;
          total_rows?: number;
          updated_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_import_runs_actor_profile_id_fkey";
            columns: ["actor_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_import_runs_proxy_session_id_fkey";
            columns: ["proxy_session_id"];
            isOneToOne: false;
            referencedRelation: "proxy_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_import_runs_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_memos: {
        Row: {
          author_teacher_id: string | null;
          body: string;
          created_at: string;
          hidden_at: string | null;
          id: string;
          proxy_session_id: string | null;
          request_id: string;
          school_year: number;
          student_id: string;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_teacher_id?: string | null;
          body: string;
          created_at?: string;
          hidden_at?: string | null;
          id?: string;
          proxy_session_id?: string | null;
          request_id: string;
          school_year: number;
          student_id: string;
          tenant_id: string;
        };
        Update: {
          author_teacher_id?: string | null;
          body?: string;
          created_at?: string;
          hidden_at?: string | null;
          id?: string;
          proxy_session_id?: string | null;
          request_id?: string;
          school_year?: number;
          student_id?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_memos_author_teacher_id_fkey";
            columns: ["author_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_memos_proxy_session_id_fkey";
            columns: ["proxy_session_id"];
            isOneToOne: false;
            referencedRelation: "proxy_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_memos_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_memos_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      teachers: {
        Row: {
          created_at: string;
          created_by: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          email: string | null;
          id: string;
          issue_claimed_at: string | null;
          landline: string | null;
          login_id: string | null;
          must_change_password: boolean;
          name: string;
          password_set_at: string | null;
          phone: string;
          position: string | null;
          profile_id: string | null;
          role: string;
          status: string;
          temp_password_hash: string | null;
          temp_password_issued_at: string | null;
          tenant_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          email?: string | null;
          id?: string;
          issue_claimed_at?: string | null;
          landline?: string | null;
          login_id?: string | null;
          must_change_password?: boolean;
          name: string;
          password_set_at?: string | null;
          phone: string;
          position?: string | null;
          profile_id?: string | null;
          role: string;
          status?: string;
          temp_password_hash?: string | null;
          temp_password_issued_at?: string | null;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          email?: string | null;
          id?: string;
          issue_claimed_at?: string | null;
          landline?: string | null;
          login_id?: string | null;
          must_change_password?: boolean;
          name?: string;
          password_set_at?: string | null;
          phone?: string;
          position?: string | null;
          profile_id?: string | null;
          role?: string;
          status?: string;
          temp_password_hash?: string | null;
          temp_password_issued_at?: string | null;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teachers_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teachers_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      tenant_code_attempts: {
        Row: {
          attempted_at: string;
          id: number;
          ip: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          id?: number;
          ip?: string | null;
          user_id?: string | null;
        };
        Update: {
          attempted_at?: string;
          id?: number;
          ip?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      tenant_service_settings: {
        Row: {
          enabled: boolean;
          ends_on: string | null;
          monthly_limit: number | null;
          program_key: string;
          starts_on: string | null;
          tenant_id: string;
          term_limit: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          enabled?: boolean;
          ends_on?: string | null;
          monthly_limit?: number | null;
          program_key: string;
          starts_on?: string | null;
          tenant_id: string;
          term_limit?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          enabled?: boolean;
          ends_on?: string | null;
          monthly_limit?: number | null;
          program_key?: string;
          starts_on?: string | null;
          tenant_id?: string;
          term_limit?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tenant_service_settings_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      tenant_usage_events: {
        Row: {
          id: string;
          profile_id: string;
          program_key: string;
          source_id: string;
          source_kind: string;
          tenant_id: string;
          used_at: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          profile_id: string;
          program_key: string;
          source_id: string;
          source_kind: string;
          tenant_id: string;
          used_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          program_key?: string;
          source_id?: string;
          source_kind?: string;
          tenant_id?: string;
          used_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tenant_usage_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tenant_usage_events_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      tenants: {
        Row: {
          address: string | null;
          code: string;
          contact_email: string | null;
          contact_mobile: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          contract_end_date: string | null;
          contract_start_date: string | null;
          created_at: string;
          created_by: string | null;
          grace_ends_on: string | null;
          homepage: string | null;
          id: string;
          info_confirmed_at: string | null;
          is_catch_all: boolean;
          main_phone: string | null;
          mou_status: string | null;
          name: string;
          org_type: string;
          product_kind: string;
          region: string;
          school_year: number;
          special_exec_rate_pct: number | null;
          special_feedback_wait_days: number | null;
          special_inactive_days: number | null;
          term_months: number | null;
          tier: string;
          time_zone: string;
          trial_end_date: string | null;
          trial_start_date: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          code: string;
          contact_email?: string | null;
          contact_mobile?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contract_end_date?: string | null;
          contract_start_date?: string | null;
          created_at?: string;
          created_by?: string | null;
          grace_ends_on?: string | null;
          homepage?: string | null;
          id?: string;
          info_confirmed_at?: string | null;
          is_catch_all?: boolean;
          main_phone?: string | null;
          mou_status?: string | null;
          name: string;
          org_type: string;
          product_kind?: string;
          region: string;
          school_year: number;
          special_exec_rate_pct?: number | null;
          special_feedback_wait_days?: number | null;
          special_inactive_days?: number | null;
          term_months?: number | null;
          tier: string;
          time_zone: string;
          trial_end_date?: string | null;
          trial_start_date?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          code?: string;
          contact_email?: string | null;
          contact_mobile?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contract_end_date?: string | null;
          contract_start_date?: string | null;
          created_at?: string;
          created_by?: string | null;
          grace_ends_on?: string | null;
          homepage?: string | null;
          id?: string;
          info_confirmed_at?: string | null;
          is_catch_all?: boolean;
          main_phone?: string | null;
          mou_status?: string | null;
          name?: string;
          org_type?: string;
          product_kind?: string;
          region?: string;
          school_year?: number;
          special_exec_rate_pct?: number | null;
          special_feedback_wait_days?: number | null;
          special_inactive_days?: number | null;
          term_months?: number | null;
          tier?: string;
          time_zone?: string;
          trial_end_date?: string | null;
          trial_start_date?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tenants_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      terms: {
        Row: {
          audience: string;
          code: string;
          content: string | null;
          created_at: string;
          effective_from: string;
          id: string;
          is_active: boolean;
          is_required: boolean;
          profile_column: string | null;
          route: string | null;
          sort_order: number;
          title: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          audience?: string;
          code: string;
          content?: string | null;
          created_at?: string;
          effective_from?: string;
          id?: string;
          is_active?: boolean;
          is_required?: boolean;
          profile_column?: string | null;
          route?: string | null;
          sort_order?: number;
          title: string;
          version: string;
        };
        Update: {
          audience?: string;
          code?: string;
          content?: string | null;
          created_at?: string;
          effective_from?: string;
          id?: string;
          is_active?: boolean;
          is_required?: boolean;
          profile_column?: string | null;
          route?: string | null;
          sort_order?: number;
          title?: string;
          version?: string;
        };
        Relationships: [];
      };
      trending_departments: {
        Row: {
          created_at: string;
          department_key: string | null;
          department_name: string;
          id: string;
          is_active: boolean;
          logo_url: string | null;
          sort_order: number;
          university_key: string | null;
          university_name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          department_key?: string | null;
          department_name: string;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          sort_order?: number;
          university_key?: string | null;
          university_name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          department_key?: string | null;
          department_name?: string;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          sort_order?: number;
          university_key?: string | null;
          university_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      university_acceptances: {
        Row: {
          count: number | null;
          created_at: string | null;
          emblem_url: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          sort_order: number | null;
          subtitle: string | null;
          track: string;
        };
        ComputedFields: never;
        Insert: {
          count?: number | null;
          created_at?: string | null;
          emblem_url?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          sort_order?: number | null;
          subtitle?: string | null;
          track?: string;
        };
        Update: {
          count?: number | null;
          created_at?: string | null;
          emblem_url?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          sort_order?: number | null;
          subtitle?: string | null;
          track?: string;
        };
        Relationships: [];
      };
      usage_status: {
        Row: {
          applicant_count: number | null;
          capacity: number | null;
          category_name: string | null;
          class_name: string | null;
          confirmed_count: number | null;
          created_at: string | null;
          id: string;
          program_name: string | null;
          remaining_count: number | null;
          status: string | null;
          term_name: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          applicant_count?: number | null;
          capacity?: number | null;
          category_name?: string | null;
          class_name?: string | null;
          confirmed_count?: number | null;
          created_at?: string | null;
          id?: string;
          program_name?: string | null;
          remaining_count?: number | null;
          status?: string | null;
          term_name?: string | null;
          updated_at?: string | null;
        };
        Update: {
          applicant_count?: number | null;
          capacity?: number | null;
          category_name?: string | null;
          class_name?: string | null;
          confirmed_count?: number | null;
          created_at?: string | null;
          id?: string;
          program_name?: string | null;
          remaining_count?: number | null;
          status?: string | null;
          term_name?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      user_term_agreements: {
        Row: {
          agreed: boolean;
          agreed_at: string;
          created_at: string;
          id: string;
          term_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agreed: boolean;
          agreed_at?: string;
          created_at?: string;
          id?: string;
          term_id: string;
          user_id: string;
        };
        Update: {
          agreed?: boolean;
          agreed_at?: string;
          created_at?: string;
          id?: string;
          term_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_term_agreements_term_id_fkey";
            columns: ["term_id"];
            isOneToOne: false;
            referencedRelation: "terms";
            referencedColumns: ["id"];
          },
        ];
      };
      winning_assessment_knowledge_items: {
        Row: {
          career_field: string | null;
          content: string;
          created_at: string | null;
          embedded_at: string | null;
          embedding: string | null;
          embedding_error: string | null;
          embedding_model: string | null;
          embedding_status: string | null;
          grade: string;
          id: string;
          is_active: boolean | null;
          keywords: string | null;
          knowledge_type: string;
          last_reviewed_at: string | null;
          memo: string | null;
          rag_use: boolean | null;
          search_text: string | null;
          source: string | null;
          source_link: string | null;
          subject: string;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          career_field?: string | null;
          content: string;
          created_at?: string | null;
          embedded_at?: string | null;
          embedding?: string | null;
          embedding_error?: string | null;
          embedding_model?: string | null;
          embedding_status?: string | null;
          grade: string;
          id?: string;
          is_active?: boolean | null;
          keywords?: string | null;
          knowledge_type: string;
          last_reviewed_at?: string | null;
          memo?: string | null;
          rag_use?: boolean | null;
          search_text?: string | null;
          source?: string | null;
          source_link?: string | null;
          subject: string;
          title: string;
          updated_at?: string | null;
        };
        Update: {
          career_field?: string | null;
          content?: string;
          created_at?: string | null;
          embedded_at?: string | null;
          embedding?: string | null;
          embedding_error?: string | null;
          embedding_model?: string | null;
          embedding_status?: string | null;
          grade?: string;
          id?: string;
          is_active?: boolean | null;
          keywords?: string | null;
          knowledge_type?: string;
          last_reviewed_at?: string | null;
          memo?: string | null;
          rag_use?: boolean | null;
          search_text?: string | null;
          source?: string | null;
          source_link?: string | null;
          subject?: string;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      winning_base_data: {
        Row: {
          content: string | null;
          created_at: string | null;
          data_type: string | null;
          id: string;
          is_active: boolean | null;
          memo: string | null;
          sort_order: number | null;
          source: string | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          content?: string | null;
          created_at?: string | null;
          data_type?: string | null;
          id?: string;
          is_active?: boolean | null;
          memo?: string | null;
          sort_order?: number | null;
          source?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Update: {
          content?: string | null;
          created_at?: string | null;
          data_type?: string | null;
          id?: string;
          is_active?: boolean | null;
          memo?: string | null;
          sort_order?: number | null;
          source?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      winning_db_inputs: {
        Row: {
          created_at: string | null;
          id: string;
          input_type: string | null;
          memo: string | null;
          parsed_data: Json | null;
          raw_data: string | null;
          title: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          input_type?: string | null;
          memo?: string | null;
          parsed_data?: Json | null;
          raw_data?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          input_type?: string | null;
          memo?: string | null;
          parsed_data?: Json | null;
          raw_data?: string | null;
          title?: string;
          updated_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      admin_access_log_entries: {
        Row: {
          action: string;
          actor_email: string | null;
          actor_kind: string | null;
          actor_login_id: string | null;
          actor_name: string;
          created_at: string;
          id: string;
          is_proxy: boolean;
          reason: string | null;
          resource_key: string;
          row_count: number | null;
          target_id: string | null;
          tenant_code: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      admin_member_directory: {
        Row: {
          activated_at: string | null;
          department: string | null;
          invited_at: string;
          invited_by: string | null;
          joined_at: string | null;
          member_email: string | null;
          member_name: string | null;
          member_phone: string | null;
          profile_id: string;
          role_id: string | null;
          role_is_super: boolean | null;
          role_name: string | null;
          status: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "admin_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_members_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "admin_roles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_refund_ledger: {
        Row: {
          admin_memo: string | null;
          completed_at: string | null;
          id: number | null;
          late_compensation: Json | null;
          order_id: string | null;
          org_code: string | null;
          paid_amount: number | null;
          processed_at: string | null;
          processed_by_name: string | null;
          program_name: string | null;
          reason: string | null;
          reason_label: string | null;
          refund_amount: number | null;
          refund_method: string | null;
          request_date: string | null;
          service_key: string | null;
          source: string | null;
          status: string | null;
          student_name: string | null;
          tenant_name: string | null;
          transaction_key: string | null;
          transfer_proof: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      admin_refund_request_entries: {
        Row: {
          account_parent_named: boolean;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_cancel_refused_at: string | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          paid_amount: number | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          processed_by_name: string | null;
          quote: Json | null;
          reason: string | null;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_name: string | null;
          student_paid: boolean | null;
          student_profile_id: string;
          tenant_name: string | null;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "refund_requests_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "admin_revenue_pending_items";
            referencedColumns: ["order_item_id"];
          },
          {
            foreignKeyName: "refund_requests_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_parent_profile_id_fkey";
            columns: ["parent_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_processed_by_fkey";
            columns: ["processed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_requests_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_revenue_items: {
        Row: {
          all_passes_revoked: boolean | null;
          approve_no: string | null;
          card_issuer_code: string | null;
          discount_amount: number | null;
          easy_pay_provider: string | null;
          has_cash_pending: boolean | null;
          has_ledger_row: boolean | null;
          has_live_pass: boolean | null;
          has_open_request: boolean | null;
          has_processing_manual_refund: boolean | null;
          item_name: string;
          list_amount: number | null;
          manual_refund_available: boolean | null;
          max_refund_amount: number | null;
          method: string | null;
          net_amount: number | null;
          open_refund_request_id: number | null;
          order_id: string;
          order_item_id: number;
          order_refunded_amount: number | null;
          order_status: string;
          paid_amount: number | null;
          paid_at: string | null;
          payer_email: string | null;
          payer_name: string | null;
          payer_phone: string | null;
          payer_profile_id: string;
          processing_manual_refund_window_key: string | null;
          quantity: number;
          refunded_amount: number;
          revenue_status: string | null;
          service_key: string | null;
          status_partial: boolean | null;
          status_word: string | null;
          student_name: string | null;
          student_profile_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_revenue_pending_items: {
        Row: {
          all_passes_revoked: boolean;
          approve_no: string | null;
          card_issuer_code: string | null;
          discount_amount: number | null;
          easy_pay_provider: string | null;
          has_cash_pending: boolean;
          has_ledger_row: boolean;
          has_live_pass: boolean;
          has_open_request: boolean;
          has_processing_manual_refund: boolean;
          item_name: string;
          list_amount: number | null;
          listed_at: string;
          manual_refund_available: boolean;
          max_refund_amount: number;
          method: string | null;
          net_amount: number | null;
          open_refund_request_id: number | null;
          order_id: string;
          order_item_id: number;
          order_refunded_amount: number;
          order_status: string;
          paid_amount: number | null;
          paid_at: string | null;
          payer_email: string | null;
          payer_name: string | null;
          payer_phone: string | null;
          payer_profile_id: string;
          processing_manual_refund_window_key: string | null;
          quantity: number;
          refunded_amount: number;
          revenue_status: string;
          service_key: string | null;
          status_partial: boolean;
          status_word: string;
          student_name: string | null;
          student_profile_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_student_profile_id_fkey";
            columns: ["student_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      admission_result_department_index: {
        Row: {
          department_key: string;
          department_name: string | null;
          tracks: string[] | null;
          university_key: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      admission_result_university_index: {
        Row: {
          dept_count: number;
          university_key: string;
          university_name: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      admission_university_resource_index: {
        Row: {
          admission_year: number;
          campus: string | null;
          detail_status: string | null;
          has_exam_schedule: boolean | null;
          has_exam_schedule_html: boolean | null;
          has_exam_schedule_json: boolean | null;
          has_minimum_requirements: boolean | null;
          has_minimum_requirements_html: boolean | null;
          has_minimum_requirements_json: boolean | null;
          has_previous_year_changes: boolean | null;
          has_previous_year_changes_html: boolean | null;
          has_previous_year_changes_json: boolean | null;
          has_recruitment_quota: boolean | null;
          has_recruitment_quota_json: boolean | null;
          has_recruitment_result_html: boolean | null;
          has_school_record_method: boolean | null;
          has_school_record_method_html: boolean | null;
          has_school_record_method_json: boolean | null;
          has_selection_method: boolean | null;
          has_selection_method_html: boolean | null;
          has_selection_method_json: boolean | null;
          id: string;
          is_active: boolean;
          jungsi_guideline_url: string | null;
          matched_hwp_name: string | null;
          matched_text_name: string | null;
          official_source_url: string | null;
          region: string;
          university_key: string;
          university_name: string;
        };
        ComputedFields: never;
        Insert: {
          admission_year?: number | null;
          campus?: string | null;
          detail_status?: string | null;
          has_exam_schedule?: never;
          has_exam_schedule_html?: never;
          has_exam_schedule_json?: never;
          has_minimum_requirements?: never;
          has_minimum_requirements_html?: never;
          has_minimum_requirements_json?: never;
          has_previous_year_changes?: never;
          has_previous_year_changes_html?: never;
          has_previous_year_changes_json?: never;
          has_recruitment_quota?: never;
          has_recruitment_quota_json?: never;
          has_recruitment_result_html?: never;
          has_school_record_method?: never;
          has_school_record_method_html?: never;
          has_school_record_method_json?: never;
          has_selection_method?: never;
          has_selection_method_html?: never;
          has_selection_method_json?: never;
          id?: string | null;
          is_active?: boolean | null;
          jungsi_guideline_url?: string | null;
          matched_hwp_name?: string | null;
          matched_text_name?: string | null;
          official_source_url?: string | null;
          region?: string | null;
          university_key?: string | null;
          university_name?: string | null;
        };
        Update: {
          admission_year?: number | null;
          campus?: string | null;
          detail_status?: string | null;
          has_exam_schedule?: never;
          has_exam_schedule_html?: never;
          has_exam_schedule_json?: never;
          has_minimum_requirements?: never;
          has_minimum_requirements_html?: never;
          has_minimum_requirements_json?: never;
          has_previous_year_changes?: never;
          has_previous_year_changes_html?: never;
          has_previous_year_changes_json?: never;
          has_recruitment_quota?: never;
          has_recruitment_quota_json?: never;
          has_recruitment_result_html?: never;
          has_school_record_method?: never;
          has_school_record_method_html?: never;
          has_school_record_method_json?: never;
          has_selection_method?: never;
          has_selection_method_html?: never;
          has_selection_method_json?: never;
          id?: string | null;
          is_active?: boolean | null;
          jungsi_guideline_url?: string | null;
          matched_hwp_name?: string | null;
          matched_text_name?: string | null;
          official_source_url?: string | null;
          region?: string | null;
          university_key?: string | null;
          university_name?: string | null;
        };
        Relationships: [];
      };
      coupon_wallet_state: {
        Row: {
          coupon_id: string;
          discount_amount: number | null;
          grant_type: string;
          grant_valid_until: string | null;
          granted_at: string;
          granted_by: string;
          is_active: boolean;
          max_uses_per_user: number | null;
          min_amount: number;
          remaining_count: number | null;
          revoked_at: string | null;
          slug: string;
          title: string;
          used_count: number | null;
          user_id: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      goal_student_state: {
        Row: {
          base_ideal_jungsi: number | null;
          base_ideal_susi: number | null;
          base_min_jungsi: number | null;
          base_min_susi: number | null;
          cum_ideal_jungsi: number;
          cum_ideal_susi: number;
          cum_min_jungsi: number;
          cum_min_susi: number;
          ideal_jungsi: number | null;
          ideal_susi: number | null;
          last_record_date: string | null;
          min_jungsi: number | null;
          min_susi: number | null;
          onboarded_at: string | null;
          profile_id: string;
          record_count: number;
          status: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      goal_university_options: {
        Row: {
          department_key: string;
          department_name: string;
          has_jungsi: boolean | null;
          has_normal: boolean | null;
          has_special: boolean | null;
          university_key: string;
          university_name: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_performance_saved_reports: {
        Row: {
          career_goal: string | null;
          design_report_id: string | null;
          evaluation_report_id: string | null;
          final_report_id: string | null;
          grade_label: string | null;
          has_design: boolean | null;
          has_evaluation: boolean | null;
          has_final: boolean | null;
          session_id: string;
          subject: string | null;
          subject_group: string | null;
          topic_title: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      check_email_signup_state: { Args: { p_email: string }; Returns: string };
      commit_performance_design_report: {
        Args: {
          p_model?: string;
          p_profile_id: string;
          p_prompt_version?: string;
          p_sections: Json;
          p_session_id: string;
          p_topic_id: string;
        };
        Returns: Json;
      };
      commit_performance_evaluation_report: {
        Args: {
          p_model?: string;
          p_profile_id: string;
          p_prompt_version?: string;
          p_score?: number;
          p_sections: Json;
          p_session_id: string;
          p_submission_id: string;
          p_summary?: string;
        };
        Returns: Json;
      };
      complete_signup_profile: {
        Args: {
          p_ads_agreed: boolean;
          p_birth_date?: string;
          p_email: string;
          p_gender?: string;
          p_guardian_consent?: boolean;
          p_guardian_phone?: string;
          p_identity_request_id?: string;
          p_identity_required_agreed: boolean;
          p_marketing_agreed: boolean;
          p_member_type: string;
          p_name: string;
          p_org_code?: string;
          p_phone: string;
          p_privacy_optional_agreed: boolean;
          p_privacy_required_agreed: boolean;
          p_region: string;
          p_school_name: string;
          p_school_type: string;
          p_terms_service_agreed: boolean;
          p_username: string;
        };
        Returns: Json;
      };
      consume_diagnosis_attempt: {
        Args: { p_attempt_id: string; p_profile_id: string; p_reason?: string };
        Returns: Json;
      };
      consume_growth_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_report_id: string };
        Returns: Json;
      };
      consume_inquiry_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      consume_performance_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      consume_selfeval_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      finalize_performance_submission: {
        Args: {
          p_profile_id: string;
          p_reason: string;
          p_sections: Json;
          p_session_id: string;
          p_submission_id: string;
        };
        Returns: Json;
      };
      fn_activate_admin_member: {
        Args: Record<PropertyKey, never>;
        Returns: {
          activated_at: string | null;
          created_at: string;
          department: string | null;
          invited_at: string;
          invited_by: string | null;
          profile_id: string;
          role_id: string | null;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "admin_members";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_add_months: {
        Args: { p_months: number; p_ts: string; p_tz: string };
        Returns: string;
      };
      fn_adjust_sale: {
        Args: {
          p_after_amount: number;
          p_before_amount: number;
          p_detail: string;
          p_order_item_id: number;
          p_processor?: string;
          p_type: string;
        };
        Returns: {
          adjust_type: string;
          after_discount: number;
          after_list: number;
          after_paid: number;
          before_discount: number;
          before_list: number;
          before_paid: number;
          created_at: string;
          created_by: string;
          detail: string;
          id: number;
          order_id: string;
          order_item_id: number;
          processor_name: string;
        };
        SetofOptions: {
          from: "*";
          to: "sale_adjustments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_admin_can: {
        Args: { p_need?: string; p_resource: string };
        Returns: boolean;
      };
      fn_admin_deduct_service_credit: {
        Args: {
          p_amount: number;
          p_profile_id: string;
          p_program_key: string;
          p_reason: string;
        };
        Returns: Json;
      };
      fn_admin_effective_permissions: {
        Args: { p_profile_id: string };
        Returns: {
          level: string;
          resource_key: string;
        }[];
      };
      fn_admin_move_student_tenant: {
        Args: {
          p_actor: string;
          p_class_name: string;
          p_grade: string;
          p_group_name: string;
          p_number: number;
          p_student: string;
          p_tenant: string;
        };
        Returns: {
          enrollment_id: string;
          from_tenant_id: string;
          tenant_id: string;
        }[];
      };
      fn_admin_requote_refund: {
        Args: { p_company_fault: boolean; p_refund_request_id: number };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_admin_save_package_product: {
        Args: {
          p_components: Json;
          p_create: boolean;
          p_id: string;
          p_values: Json;
        };
        Returns: boolean;
      };
      fn_admin_save_product_order: {
        Args: { p_categories: Json };
        Returns: boolean;
      };
      fn_admin_set_profile_tenant: {
        Args: { p_profile_id: string; p_tenant_id: string };
        Returns: undefined;
      };
      fn_admin_transition_refund: {
        Args: {
          p_action: string;
          p_reason?: string;
          p_refund_request_id: number;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_age_14_reached: {
        Args: { p_birth: string; p_on: string };
        Returns: boolean;
      };
      fn_agree_payment_terms: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      fn_ai_telemetry_citations: {
        Args: { p_from: string; p_to: string };
        Returns: {
          cited_count: number;
          hit_count: number;
          is_active: boolean;
          knowledge_type: string;
          last_cited_at: string;
          last_hit_at: string;
          resource_id: string;
          title: string;
        }[];
      };
      fn_ai_telemetry_daily_summary: {
        Args: {
          p_from: string;
          p_service?: string;
          p_to: string;
          p_tz?: string;
        };
        Returns: {
          avg_ms: number;
          cached_tokens: number;
          calls: number;
          day: string;
          error_calls: number;
          model: string;
          ok_calls: number;
          output_tokens: number;
          p50_ms: number;
          p95_ms: number;
          prompt_tokens: number;
          retried_calls: number;
          service: string;
          thoughts_tokens: number;
        }[];
      };
      fn_anonymize_expired_b2b_members: {
        Args: {
          p_actor_email?: string;
          p_actor_profile?: string;
          p_targets?: string[];
          p_tenant?: string;
        };
        Returns: {
          grace_end: string;
          members_anonymized: number;
          members_protected: number;
          members_skipped: number;
          not_processed: number;
          not_yet: boolean;
          tenants_processed: number;
        }[];
      };
      fn_assignment_set: {
        Args: {
          p_add: Json;
          p_primary: string;
          p_remove_class_ids: string[];
          p_teacher_id: string;
          p_tenant: string;
        };
        Returns: undefined;
      };
      fn_auth_user_id_by_email: { Args: { p_email: string }; Returns: string };
      fn_cancel_sale: {
        Args: {
          p_detail: string;
          p_order_id: string;
          p_processor?: string;
          p_refund_needed?: boolean;
          p_type: string;
        };
        Returns: {
          amount: number;
          cancel_type: string;
          created_at: string;
          created_by: string;
          detail: string;
          order_id: string;
          processor_name: string;
          refund_request_id: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "sale_cancellations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_catch_all_join_tenant: {
        Args: {
          p_class_name: string;
          p_code: string;
          p_grade: string;
          p_group_name: string;
          p_number: number;
          p_user: string;
        };
        Returns: {
          enrollment_id: string;
          tenant_id: string;
          tenant_name: string;
        }[];
      };
      fn_catch_all_tenant_lookup: {
        Args: { p_code: string; p_user: string };
        Returns: {
          id: string;
          name: string;
          org_type: string;
        }[];
      };
      fn_claim_order_payment: {
        Args: { p_order_id: string; p_payer: string };
        Returns: Json;
      };
      fn_claim_service_coupon: {
        Args: {
          p_code?: string;
          p_coupon_id?: string;
          p_student_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      fn_class_delete: {
        Args: { p_class_id: string; p_tenant: string };
        Returns: {
          grade: string;
          id: string;
          name: string;
        }[];
      };
      fn_class_ensure: {
        Args: {
          p_grade: string;
          p_group_id: string;
          p_raw_name: string;
          p_school_year: number;
          p_tenant_id: string;
        };
        Returns: string;
      };
      fn_close_settlement: {
        Args: { p_admin: string; p_date: string; p_tz: string };
        Returns: {
          closed_at: string;
          discount_amount: number;
          net_amount: number;
          paid_amount: number;
          refund_amount: number;
          sale_amount: number;
          settlement_date: string;
        }[];
      };
      fn_complete_cash_refund: {
        Args: { p_refund_request_id: number; p_transfer_proof: string };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_complete_refund: {
        Args: { p_admin_memo?: string; p_refund_request_id: number };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_consent_enrollment: {
        Args: { p_order_id: string };
        Returns: {
          amount: number;
          approval_method: string;
          approval_status: string;
          consented_at: string;
          order_id: string;
          status: string;
        }[];
      };
      fn_console_actor: {
        Args: { p_profile_id: string };
        Returns: {
          class_ids: string[];
          kind: string;
          must_change_password: boolean;
          proxy_session_id: string;
          teacher_id: string;
          tenant_id: string;
        }[];
      };
      fn_consume_tenant_diagnosis: {
        Args: { p_attempt_id: string; p_profile: string };
        Returns: string;
      };
      fn_consume_tenant_usage: {
        Args: {
          p_profile: string;
          p_program_key: string;
          p_source_id: string;
          p_source_kind: string;
        };
        Returns: string;
      };
      fn_correct_refund_ledger_line: {
        Args: { p_id: number; p_reason: string; p_source: string };
        Returns: number;
      };
      fn_coupon_by_code:
        | {
            Args: {
              p_code: string;
              p_student_profile_id?: string;
              p_subtotal?: number;
            };
            Returns: {
              discount_amount: number;
              eligible: boolean;
              id: string;
              is_active: boolean;
              min_amount: number;
              owner_is_student: boolean;
              owner_profile_id: string;
              reason: string;
              title: string;
              valid_until: string;
            }[];
          }
        | {
            Args: {
              p_code: string;
              p_order_id?: string;
              p_student_profile_id?: string;
              p_subtotal?: number;
            };
            Returns: {
              discount_amount: number;
              eligible: boolean;
              id: string;
              is_active: boolean;
              min_amount: number;
              owner_is_student: boolean;
              owner_profile_id: string;
              reason: string;
              title: string;
              valid_until: string;
            }[];
          };
      fn_coupon_discount: {
        Args: {
          p_amount: number;
          p_base: number;
          p_max: number;
          p_rate: number;
          p_type: string;
        };
        Returns: number;
      };
      fn_coupon_global_redeemed: {
        Args: {
          p_at?: string;
          p_coupon_id: string;
          p_exclude_order_id?: string;
        };
        Returns: boolean;
      };
      fn_coupon_grant_valid_months: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      fn_coupon_grant_valid_until: {
        Args: { p_coupon_id: string; p_user_id: string };
        Returns: string;
      };
      fn_coupon_is_granted: {
        Args: { p_coupon_id: string; p_user_id: string };
        Returns: boolean;
      };
      fn_coupon_is_redeemed: {
        Args: {
          p_at?: string;
          p_coupon_id: string;
          p_exclude_order_id?: string;
          p_user_id: string;
        };
        Returns: boolean;
      };
      fn_coupon_issue_valid_until: {
        Args: { p_no_expiry: boolean; p_today: string; p_valid_days: number };
        Returns: string;
      };
      fn_coupon_min_paid_amount: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      fn_coupon_order_scope: {
        Args: { p_coupon_id: string; p_order_id: string };
        Returns: {
          amount: number;
          order_item_ids: number[];
          restricted: boolean;
        }[];
      };
      fn_coupon_org_matches: {
        Args: {
          p_coupon_org_code: string;
          p_parent: string;
          p_student: string;
        };
        Returns: boolean;
      };
      fn_coupon_pending_hold_minutes: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      fn_create_tenant: {
        Args: {
          p_name: string;
          p_org_type: string;
          p_region: string;
          p_tier: string;
          p_time_zone: string;
        };
        Returns: {
          address: string | null;
          code: string;
          contact_email: string | null;
          contact_mobile: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          contract_end_date: string | null;
          contract_start_date: string | null;
          created_at: string;
          created_by: string | null;
          grace_ends_on: string | null;
          homepage: string | null;
          id: string;
          info_confirmed_at: string | null;
          is_catch_all: boolean;
          main_phone: string | null;
          mou_status: string | null;
          name: string;
          org_type: string;
          product_kind: string;
          region: string;
          school_year: number;
          special_exec_rate_pct: number | null;
          special_feedback_wait_days: number | null;
          special_inactive_days: number | null;
          term_months: number | null;
          tier: string;
          time_zone: string;
          trial_end_date: string | null;
          trial_start_date: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "tenants";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_day_start: { Args: { p_date: string; p_tz: string }; Returns: string };
      fn_decide_enrollment_change: {
        Args: {
          p_actor: string;
          p_approve: boolean;
          p_change_id: string;
          p_reject_reason: string;
        };
        Returns: string;
      };
      fn_delete_account: { Args: { p_user_id: string }; Returns: string };
      fn_enrollment_confirm: {
        Args: {
          p_actor: string;
          p_allowed_class_ids?: string[];
          p_expected_version: number;
          p_student: string;
          p_tenant: string;
        };
        Returns: {
          changed: boolean;
          enrollment_id: string;
          version: number;
        }[];
      };
      fn_enrollment_join: {
        Args: {
          p_class_name: string;
          p_grade: string;
          p_group_name: string;
          p_number: number;
          p_student: string;
          p_tenant: string;
        };
        Returns: {
          class_id: string;
          enrollment_id: string;
          version: number;
        }[];
      };
      fn_enrollment_mark_confirmed: {
        Args: { p_actor: string; p_enrollment: string };
        Returns: boolean;
      };
      fn_enrollment_update: {
        Args: {
          p_actor: string;
          p_allowed_class_ids?: string[];
          p_apply_year: number;
          p_expected_version: number;
          p_kind: string;
          p_reason: string;
          p_student: string;
          p_tenant: string;
          p_to_class_id: string;
          p_to_grade: string;
          p_to_number: number;
        };
        Returns: {
          enrollment_id: string;
          version: number;
        }[];
      };
      fn_entitlement_preview: {
        Args: {
          p_order_id: string;
          p_paid_at?: string;
          p_product_ids?: string[];
          p_tz: string;
        };
        Returns: {
          expires_at: string;
          program_key: string;
          program_name: string;
          starts_at: string;
        }[];
      };
      fn_entitlement_window: {
        Args: {
          p_addon: boolean;
          p_anchor: string;
          p_months: number;
          p_new_order: boolean;
          p_prior_end?: string;
          p_profile: string;
          p_program_key: string;
          p_sessions: number;
          p_tz: string;
          p_validity_days: number;
        };
        Returns: Record<string, unknown>;
      };
      fn_extra_class_add: {
        Args: {
          p_actor: string;
          p_class: string;
          p_student: string;
          p_tenant: string;
        };
        Returns: boolean;
      };
      fn_extra_class_remove: {
        Args: {
          p_actor: string;
          p_class: string;
          p_student: string;
          p_tenant: string;
        };
        Returns: boolean;
      };
      fn_finalize_paid_order: {
        Args: {
          p_confirm_amount?: number;
          p_is_test_payment?: boolean;
          p_method: string;
          p_order_id: string;
          p_paid_at: string;
          p_payment_key: string;
          p_raw: Json;
          p_require_pending_or_failed?: boolean;
          p_restore_revoked?: boolean;
          p_status: string;
        };
        Returns: Json;
      };
      fn_first_password_claim: {
        Args: { p_profile_id: string; p_temp_hash: string };
        Returns: boolean;
      };
      fn_first_password_restore: {
        Args: {
          p_profile_id: string;
          p_temp_expires_at: string;
          p_temp_hash: string;
        };
        Returns: boolean;
      };
      fn_generate_teacher_login_id: {
        Args: { p_tenant_id: string };
        Returns: string;
      };
      fn_generate_tenant_code: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      fn_goal_reset_student: {
        Args: { p_profile_id: string };
        Returns: undefined;
      };
      fn_grant_after_30_days_coupons: {
        Args: { p_now?: string };
        Returns: number;
      };
      fn_grant_coupon: {
        Args: { p_coupon_id: string; p_user_id: string };
        Returns: {
          coupon_id: string;
          granted_at: string;
          granted_by: string;
          id: number;
          revoke_reason: string | null;
          revoked_at: string | null;
          user_id: string;
          valid_until: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "coupon_grants";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_grant_program_access_for_order: {
        Args: {
          p_order_id: string;
          p_paid_at?: string;
          p_restore_revoked?: boolean;
          p_user_id: string;
        };
        Returns: Json;
      };
      fn_grant_signup_coupons_for_user: {
        Args: { p_user_id: string };
        Returns: number;
      };
      fn_group_soft_delete: {
        Args: { p_actor: string; p_group: string; p_tenant: string };
        Returns: undefined;
      };
      fn_growth_claim_step: {
        Args: {
          p_profile_id: string;
          p_report_id: string;
          p_stale_seconds?: number;
          p_step: number;
        };
        Returns: Json;
      };
      fn_growth_commit_collect: {
        Args: {
          p_activity_ids: string[];
          p_grade_inputs: Json;
          p_profile_id: string;
          p_report_id: string;
          p_track: string;
        };
        Returns: boolean;
      };
      fn_growth_complete_report: {
        Args: {
          p_plan_items: Json;
          p_profile: Json;
          p_profile_id: string;
          p_report_id: string;
          p_sections: Json;
        };
        Returns: Json;
      };
      fn_growth_finish_step: {
        Args: {
          p_extra_attempts?: number;
          p_issues?: Json;
          p_ok: boolean;
          p_patch?: Json;
          p_profile_id: string;
          p_report_id: string;
          p_step: number;
        };
        Returns: boolean;
      };
      fn_growth_merge_survey_answers: {
        Args: { p_patch: Json; p_profile_id: string; p_report_id: string };
        Returns: Json;
      };
      fn_growth_terminate_report: {
        Args: {
          p_profile_id: string;
          p_reason: string;
          p_report_id: string;
          p_step: number;
        };
        Returns: Json;
      };
      fn_hq_b2c_summary: {
        Args: {
          p_from: string;
          p_include_internal: boolean;
          p_to: string;
          p_tz: string;
        };
        Returns: {
          by_member_type: Json;
          member_total: number;
          net_amount: number;
          order_count: number;
          paid_amount: number;
          paying_members: number;
          refunded_amount: number;
        }[];
      };
      fn_hq_buckets: {
        Args: {
          p_from: string;
          p_grain: string;
          p_mau_mode: string;
          p_to: string;
        };
        Returns: {
          bucket_end: string;
          bucket_start: string;
        }[];
      };
      fn_hq_is_b2c_tenant: { Args: { p_tenant_id: string }; Returns: boolean };
      fn_hq_login_buckets: {
        Args: {
          p_from: string;
          p_grain: string;
          p_include_internal: boolean;
          p_mau_mode: string;
          p_scope: string;
          p_to: string;
          p_tz: string;
        };
        Returns: {
          bucket_end: string;
          bucket_start: string;
          by_member_type: Json;
          members: number;
          source: string;
        }[];
      };
      fn_hq_login_log: {
        Args: {
          p_from: string;
          p_include_internal: boolean;
          p_limit: number;
          p_offset: number;
          p_to: string;
          p_tz: string;
        };
        Returns: {
          first_seen_at: string;
          login_date: string;
          member_type: string;
          name: string;
          profile_id: string;
          tenant_name: string;
          total_count: number;
        }[];
      };
      fn_hq_stat_included: {
        Args: { p_include_internal: boolean; p_profile_id: string };
        Returns: boolean;
      };
      fn_hq_tenant_overview: {
        Args: { p_include_internal: boolean };
        Returns: {
          contract_end_date: string;
          contract_start_date: string;
          contract_status: string;
          grace_end: string;
          last_activity_at: string;
          name: string;
          org_type: string;
          region: string;
          student_count: number;
          student_without_enrollment_count: number;
          teacher_count: number;
          tenant_id: string;
          trial_end_date: string;
          trial_start_date: string;
        }[];
      };
      fn_hq_tenant_students: {
        Args: { p_include_internal: boolean };
        Returns: {
          has_enrollment: boolean;
          profile_id: string;
          tenant_id: string;
        }[];
      };
      fn_hq_tenant_usage: {
        Args: { p_include_internal: boolean };
        Returns: {
          month_capped_students: number;
          month_limit: number;
          month_used: number;
          program_key: string;
          provided: boolean;
          tenant_id: string;
          term_capped_students: number;
          term_limit: number;
          term_resets_on: string;
          term_used: number;
        }[];
      };
      fn_hq_trend_buckets: {
        Args: {
          p_from: string;
          p_grain: string;
          p_include_internal: boolean;
          p_mau_mode: string;
          p_to: string;
          p_tz: string;
        };
        Returns: {
          bucket_end: string;
          bucket_start: string;
          paid_orders: number;
          signups: number;
          signups_by_member_type: Json;
        }[];
      };
      fn_idempotency_claim: {
        Args: {
          p_hash: string;
          p_key: string;
          p_route: string;
          p_user: string;
        };
        Returns: Json;
      };
      fn_idempotency_complete: {
        Args: {
          p_body: Json;
          p_key: string;
          p_route: string;
          p_status: number;
          p_user: string;
        };
        Returns: undefined;
      };
      fn_idempotency_release: {
        Args: { p_key: string; p_route: string; p_user: string };
        Returns: undefined;
      };
      fn_inquiry_claim_generation: {
        Args: {
          p_mode: string;
          p_profile_id: string;
          p_session_id: string;
          p_stale_seconds?: number;
        };
        Returns: Json;
      };
      fn_inquiry_finalize: {
        Args: { p_fields: Json; p_profile_id: string; p_session_id: string };
        Returns: Json;
      };
      fn_inquiry_finish_generation: {
        Args: {
          p_extra_attempts?: number;
          p_issues?: Json;
          p_mode: string;
          p_ok: boolean;
          p_profile_id: string;
          p_session_id: string;
        };
        Returns: boolean;
      };
      fn_inquiry_terminate_session: {
        Args: {
          p_mode: string;
          p_profile_id: string;
          p_reason: string;
          p_session_id: string;
        };
        Returns: Json;
      };
      fn_is_active_admin: { Args: { p_profile_id?: string }; Returns: boolean };
      fn_is_linked_pair: {
        Args: { p_a: string; p_b: string };
        Returns: boolean;
      };
      fn_is_qa_account: { Args: { p_profile_id?: string }; Returns: boolean };
      fn_is_super_admin: { Args: { p_profile_id?: string }; Returns: boolean };
      fn_is_valid_time_zone: { Args: { p_tz: string }; Returns: boolean };
      fn_issue_account: {
        Args: {
          p_actor: string;
          p_birth_date: string;
          p_guardian_phone: string;
          p_ip: string;
          p_login_id: string;
          p_member_type: string;
          p_name: string;
          p_phone: string;
          p_profile_id: string;
          p_school_name: string;
          p_temp_expires_at: string;
          p_temp_hash: string;
          p_time_zone: string;
        };
        Returns: undefined;
      };
      fn_issued_account_reissue: {
        Args: {
          p_actor: string;
          p_ip: string;
          p_login_id: string;
          p_temp_expires_at: string;
          p_temp_hash: string;
        };
        Returns: string;
      };
      fn_kakao_clear_generated_password: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      fn_kakao_signup_leftover: { Args: { p_email: string }; Returns: Json };
      fn_knowledge_near_duplicates: {
        Args: {
          filter_knowledge_type: string;
          match_count: number;
          min_similarity: number;
          query_embedding: string;
        };
        Returns: {
          id: string;
          similarity: number;
          title: string;
        }[];
      };
      fn_late_cancel_blocked: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_local_date: { Args: { p_ts: string; p_tz: string }; Returns: string };
      fn_login_lock_begin: {
        Args: { p_account_hash: string; p_pair_hash: string };
        Returns: {
          account_attempt_no: number;
          attempt_no: number;
          outcome: string;
          retry_after_s: number;
        }[];
      };
      fn_login_lock_end: {
        Args: {
          p_account_attempt_no?: number;
          p_account_hash: string;
          p_attempt_no?: number;
          p_outcome: string;
          p_pair_hash: string;
        };
        Returns: undefined;
      };
      fn_login_resolve_email: { Args: { p_username: string }; Returns: string };
      fn_manual_refund_apply_completion: {
        Args: {
          p_grant_ids: string[];
          p_order_id: string;
          p_order_item_ids: number[];
          p_user_id: string;
        };
        Returns: undefined;
      };
      fn_manual_refund_available: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_manual_refund_cash_allowed: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_manual_refund_complete_cash: {
        Args: { p_manual_refund_id: number; p_transfer_proof: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_context: { Args: { p_order_id: string }; Returns: Json };
      fn_manual_refund_fail: {
        Args: { p_window_key: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_fail_after_lookup: {
        Args: { p_window_key: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_finalize: {
        Args: { p_toss_cancel: Json; p_window_key: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_parent_named: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_manual_refund_record_reply: {
        Args: { p_reply: Json; p_window_key: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_reserve: {
        Args: {
          p_adjusted: boolean;
          p_amount: number;
          p_fingerprint: string;
          p_grant_ids?: string[];
          p_kind: string;
          p_method: string;
          p_order_id: string;
          p_order_item_ids: number[];
          p_reason: string;
          p_refund_account: string;
          p_refund_bank: string;
          p_refund_holder: string;
          p_request_date: string;
          p_window_key: string;
        };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_manual_refund_resume: {
        Args: { p_window_key: string };
        Returns: {
          account_parent_named: boolean;
          adjusted: boolean;
          amount: number;
          cash_pending_at: string | null;
          completed_at: string | null;
          created_at: string;
          grant_ids: string[] | null;
          id: number;
          last_toss_reply: Json | null;
          order_id: string;
          order_item_ids: number[] | null;
          payer_user_id: string;
          processed_by: string | null;
          reason: string;
          refund_account: string | null;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_kind: string;
          refund_method: string;
          request_date: string;
          request_fingerprint: string;
          status: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          window_key: string;
        };
        SetofOptions: {
          from: "*";
          to: "manual_refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_mark_program_entry: {
        Args: { p_program_key: string };
        Returns: undefined;
      };
      fn_matched_org_codes: {
        Args: { p_student_profile_id?: string };
        Returns: string[];
      };
      fn_matched_tenant_ids: {
        Args: { p_student_profile_id?: string };
        Returns: string[];
      };
      fn_member_purge_preview: {
        Args: { p_tenant: string };
        Returns: {
          class_label: string;
          contract_end: string;
          grace_end: string;
          grade: string;
          local_today: string;
          name: string;
          number: number;
          profile_id: string;
          protected: boolean;
        }[];
      };
      fn_my_order_status: {
        Args: { p_order_ids: string[] };
        Returns: {
          max_refund_amount: number;
          order_id: string;
          refunded_amount: number;
          status_word: string;
        }[];
      };
      fn_my_tenant: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
        }[];
      };
      fn_my_usage_state: {
        Args: { p_program_key: string };
        Returns: {
          allowed: boolean;
          deny_reason: string;
          month_limit: number;
          month_remaining: number;
          month_resets_on: string;
          month_used: number;
          term_limit: number;
          term_remaining: number;
          term_resets_on: string;
          term_used: number;
        }[];
      };
      fn_normalize_class_name: {
        Args: { p_org_type: string; p_raw: string };
        Returns: string;
      };
      fn_normalize_tenant_code: { Args: { p: string }; Returns: string };
      fn_open_auto_cancel_refund: {
        Args: {
          p_failure: Json;
          p_kind: string;
          p_method: string;
          p_order_id: string;
          p_paid_at: string;
          p_payment_key: string;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_order_all_passes_revoked: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_order_completed_refund_amount: {
        Args: { p_order_id: string };
        Returns: number;
      };
      fn_order_consumption_state: {
        Args: { p_order_id: string };
        Returns: {
          consumed: boolean;
          consumed_period: string;
          consumed_sessions: string;
        }[];
      };
      fn_order_has_live_pass: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_order_has_open_refund_request: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_order_item_live: {
        Args: { p_order_item_id: number };
        Returns: boolean;
      };
      fn_order_paid_split: {
        Args: { p_order_id: string };
        Returns: {
          order_item_id: number;
          paid_amount: number;
          program_key: string;
        }[];
      };
      fn_order_payment_hold_interval: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      fn_order_processable_refund_request: {
        Args: { p_order_id: string };
        Returns: number;
      };
      fn_order_status_open_refund_request: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_order_status_words: {
        Args: { p_order_id: string };
        Returns: {
          partial: boolean;
          status_word: string;
        }[];
      };
      fn_order_virtual_account_expired: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      fn_parent_children: {
        Args: Record<PropertyKey, never>;
        Returns: {
          link_id: string;
          link_status: string;
          linked_at: string;
          school_name: string;
          school_type: string;
          services: Json;
          student_name: string;
          student_profile_id: string;
        }[];
      };
      fn_parent_create_enrollment: {
        Args: { p_items: Json; p_original_order_id: string };
        Returns: {
          amount: number;
          discount_amount: number;
          order_id: string;
        }[];
      };
      fn_parent_create_purchase: {
        Args: { p_coupon_ids?: string[]; p_items: Json; p_user_id: string };
        Returns: {
          amount: number;
          discount_amount: number;
          list_amount: number;
          order_id: string;
          order_name: string;
        }[];
      };
      fn_premium_actor_audit: {
        Args: {
          p_action: string;
          p_actor: string;
          p_as_teacher: boolean;
          p_ip: string;
          p_meta: Json;
          p_student: string;
          p_tenant: string;
        };
        Returns: undefined;
      };
      fn_premium_add_material: {
        Args: {
          p_actor: string;
          p_file_name: string;
          p_format: string;
          p_ip: string;
          p_item: string;
          p_kind: string;
          p_round: string;
          p_size_bytes: number;
          p_storage_path: string;
          p_student: string;
        };
        Returns: {
          created: boolean;
          material_id: string;
          notification_ids: string[];
        }[];
      };
      fn_premium_audit: {
        Args: {
          p_action: string;
          p_actor: string;
          p_after: Json;
          p_before: Json;
          p_designation: Omit<
            Database["public"]["Tables"]["premium_designations"]["Row"],
            Database["public"]["Tables"]["premium_designations"]["ComputedFields"]
          >;
          p_ip: string;
        };
        Returns: undefined;
      };
      fn_premium_coupon_excluded: {
        Args: { p_user: string };
        Returns: boolean;
      };
      fn_premium_designate: {
        Args: {
          p_actor: string;
          p_birth_date: string;
          p_class: string;
          p_contract_parent: string;
          p_end: string;
          p_grade: string;
          p_ip: string;
          p_parent_share_consent: boolean;
          p_phone: string;
          p_start: string;
          p_student: string;
          p_tenant: string;
          p_time_zone: string;
          p_under14_consent: boolean;
        };
        Returns: string;
      };
      fn_premium_entry_allowed: {
        Args: { p_consultant: string; p_student: string };
        Returns: boolean;
      };
      fn_premium_entry_close: {
        Args: { p_consultant: string; p_ip: string; p_reason: string };
        Returns: string;
      };
      fn_premium_entry_end: {
        Args: { p_consultant: string; p_ip: string };
        Returns: string;
      };
      fn_premium_entry_start: {
        Args: {
          p_consultant: string;
          p_ip: string;
          p_service: string;
          p_student: string;
        };
        Returns: string;
      };
      fn_premium_entry_student: {
        Args: { p_consultant: string; p_session: string };
        Returns: {
          service: string;
          student_id: string;
        }[];
      };
      fn_premium_in_period: { Args: { p_student: string }; Returns: boolean };
      fn_premium_is_assigned: {
        Args: { p_consultant: string; p_student: string };
        Returns: boolean;
      };
      fn_premium_notify: {
        Args: {
          p_content: string;
          p_event: string;
          p_notification_id: string;
          p_recipient: string;
          p_student: string;
        };
        Returns: string;
      };
      fn_premium_parent_can_view: {
        Args: {
          p_from: string;
          p_parent: string;
          p_student: string;
          p_to: string;
        };
        Returns: boolean;
      };
      fn_premium_release: {
        Args: {
          p_actor: string;
          p_designation: string;
          p_ip: string;
          p_version: number;
        };
        Returns: {
          class_needed: boolean;
          restore_error: string;
        }[];
      };
      fn_premium_request_consult: {
        Args: { p_message: string; p_service: string; p_student: string };
        Returns: {
          notification_ids: string[];
          request_id: number;
        }[];
      };
      fn_premium_update: {
        Args: {
          p_actor: string;
          p_birth_date: string;
          p_contract_parent: string;
          p_designation: string;
          p_end: string;
          p_ip: string;
          p_parent_share_consent: boolean;
          p_phone: string;
          p_start: string;
          p_time_zone: string;
          p_under14_consent: boolean;
          p_version: number;
        };
        Returns: number;
      };
      fn_product_entitlement_terms: {
        Args: { p_product_id: string };
        Returns: Json;
      };
      fn_product_org_matches: {
        Args: { p_org_code: string; p_parent: string; p_student: string };
        Returns: boolean;
      };
      fn_program_access_grants_summary: {
        Args: { p_profile_id: string; p_program_key: string };
        Returns: {
          expires_at: string;
          live_count: number;
          quota_total: number;
          quota_used: number;
          unlimited_period: boolean;
          unlimited_sessions: boolean;
        }[];
      };
      fn_program_access_state: {
        Args: { p_profile_id: string; p_program_keys: string[] };
        Returns: {
          allowed: boolean;
          expires_at: string;
          program_key: string;
          quota_total: number;
          quota_used: number;
          reason: string;
          unlimited_period: boolean;
          unlimited_sessions: boolean;
        }[];
      };
      fn_proxy_end: { Args: { p_admin: string }; Returns: string };
      fn_proxy_start: {
        Args: { p_admin: string; p_reason: string; p_tenant: string };
        Returns: string;
      };
      fn_purge_b2b_retention: {
        Args: Record<PropertyKey, never>;
        Returns: {
          access_logs_deleted: number;
          counsel_statuses_deleted: number;
          enrollment_changes_deleted: number;
          enrollments_deleted: number;
          login_days_deleted: number;
          memos_deleted: number;
          student_flags_deleted: number;
        }[];
      };
      fn_qa_assert_parent_link: {
        Args: { p_parent: string; p_student: string };
        Returns: undefined;
      };
      fn_qa_assert_tenant_join: {
        Args: { p_tenant: string; p_user: string };
        Returns: undefined;
      };
      fn_qna_create_post: {
        Args: {
          p_attachment_ids: string[];
          p_author_id: string;
          p_author_name: string;
          p_author_org: string;
          p_body: string;
          p_contact_name: string;
          p_expected_users: number;
          p_is_secret: boolean;
          p_kind: string;
          p_org_name: string;
          p_org_type: string;
          p_title: string;
        };
        Returns: {
          admin_memo: string | null;
          answer_body: string | null;
          answered_at: string | null;
          answered_by: string | null;
          assignee_id: string | null;
          author_id: string | null;
          author_name: string;
          author_org: string | null;
          body: string;
          contact_name: string | null;
          created_at: string;
          deleted_at: string | null;
          expected_users: number | null;
          hidden_at: string | null;
          hidden_by: string | null;
          id: string;
          is_secret: boolean;
          kind: string;
          number: number;
          org_name: string | null;
          org_type: string | null;
          original_body: string | null;
          original_title: string | null;
          redacted_at: string | null;
          redacted_by: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "qna_posts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_qna_update_post: {
        Args: {
          p_attachment_ids: string[];
          p_author_id: string;
          p_body: string;
          p_contact_name: string;
          p_expected_users: number;
          p_is_secret: boolean;
          p_org_name: string;
          p_org_type: string;
          p_post_id: string;
          p_title: string;
        };
        Returns: {
          admin_memo: string | null;
          answer_body: string | null;
          answered_at: string | null;
          answered_by: string | null;
          assignee_id: string | null;
          author_id: string | null;
          author_name: string;
          author_org: string | null;
          body: string;
          contact_name: string | null;
          created_at: string;
          deleted_at: string | null;
          expected_users: number | null;
          hidden_at: string | null;
          hidden_by: string | null;
          id: string;
          is_secret: boolean;
          kind: string;
          number: number;
          org_name: string | null;
          org_type: string | null;
          original_body: string | null;
          original_title: string | null;
          redacted_at: string | null;
          redacted_by: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "qna_posts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_raise_number_taken: {
        Args: { p_class: string; p_number: number };
        Returns: undefined;
      };
      fn_reapply_system_refund: {
        Args: { p_refund_request_id: number };
        Returns: number;
      };
      fn_record_auto_cancel: {
        Args: {
          p_auto_cancel: Json;
          p_cancel: Json;
          p_method: string;
          p_order_id: string;
          p_paid_at: string;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_refund_completed_amount: {
        Args: { p_order_id: string };
        Returns: number;
      };
      fn_refund_max_amount: { Args: { p_order_id: string }; Returns: number };
      fn_refund_quote: {
        Args: {
          p_at?: string;
          p_company_fault?: boolean;
          p_grant_ids?: string[];
          p_order_id: string;
          p_order_item_ids?: number[];
        };
        Returns: {
          bundle_return_amount: number;
          company_fault: boolean;
          coupon_restore: boolean;
          fee_amount: number;
          gross_amount: number;
          lines: Json;
          needs_review: boolean;
          order_id: string;
          policy_code: string;
          refund_amount: number;
          scope: string;
          started: boolean;
          terms_version: string;
          within_withdrawal: boolean;
        }[];
      };
      fn_release_order_payment: {
        Args: { p_order_id: string; p_started_at: string };
        Returns: undefined;
      };
      fn_request_enrollment: {
        Args: {
          p_customer_email: string;
          p_items: Json;
          p_list_amount: number;
          p_order_id: string;
          p_order_name: string;
          p_parent_profile_id: string;
          p_student_profile_id: string;
          p_subtotal: number;
        };
        Returns: {
          amount: number;
          discount_amount: number;
          order_id: string;
        }[];
      };
      fn_request_enrollment_change: {
        Args: {
          p_to_class_name: string;
          p_to_grade: string;
          p_to_group_name: string;
          p_to_number: number;
        };
        Returns: string;
      };
      fn_request_refund: {
        Args: {
          p_account_parent_named?: boolean;
          p_order_id: string;
          p_order_item_ids?: number[];
          p_reason: string;
          p_refund_account?: string;
          p_refund_bank?: string;
          p_refund_holder?: string;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_resolve_tenant_code: { Args: { p_code: string }; Returns: string };
      fn_respond_enrollment: {
        Args: {
          p_approve: boolean;
          p_coupon_ids?: string[];
          p_order_id: string;
          p_reject_reason?: string;
        };
        Returns: {
          amount: number;
          applied_coupon_ids: string[];
          approval_status: string;
          discount_amount: number;
          order_id: string;
          skipped_coupon_ids: string[];
          status: string;
        }[];
      };
      fn_respond_refund: {
        Args: {
          p_account_parent_named?: boolean;
          p_approve: boolean;
          p_refund_account?: string;
          p_refund_bank?: string;
          p_refund_holder?: string;
          p_refund_request_id: number;
          p_reject_reason?: string;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_revalidate_order_coupons: {
        Args: { p_order_id: string };
        Returns: {
          coupon_id: string;
          ok: boolean;
          reason: string;
        }[];
      };
      fn_revoke_coupon_grant: {
        Args: { p_grant_id: number; p_reason?: string };
        Returns: {
          coupon_id: string;
          granted_at: string;
          granted_by: string;
          id: number;
          revoke_reason: string | null;
          revoked_at: string | null;
          user_id: string;
          valid_until: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "coupon_grants";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_revoke_program_access_for_order: {
        Args: {
          p_grant_ids?: string[];
          p_order_id: string;
          p_order_item_ids?: number[];
          p_payment_status?: string;
          p_reason?: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      fn_roster_midyear: {
        Args: {
          p_actor: string;
          p_pending: Json;
          p_rows: Json;
          p_tenant: string;
        };
        Returns: {
          pending_deleted: number;
          pending_skipped: number;
          pending_stored: number;
          skipped_count: number;
          updated_count: number;
        }[];
      };
      fn_roster_mixed_pending_targets: {
        Args: { p_pending: Json };
        Returns: {
          class_name: string;
          group_id: string;
        }[];
      };
      fn_roster_pending_lock: {
        Args: { p_tenant: string; p_year: number };
        Returns: undefined;
      };
      fn_roster_pending_replace: {
        Args: {
          p_actor: string;
          p_classes?: string[];
          p_rows: Json;
          p_tenant: string;
          p_year: number;
        };
        Returns: {
          deleted_count: number;
          skipped_count: number;
          stored_count: number;
        }[];
      };
      fn_roster_rollover: {
        Args: {
          p_actor: string;
          p_pending: Json;
          p_rows: Json;
          p_tenant: string;
          p_to_year: number;
        };
        Returns: {
          assigned_count: number;
          graduated_count: number;
          pending_deleted: number;
          pending_skipped: number;
          pending_stored: number;
          promoted_count: number;
          skipped_count: number;
        }[];
      };
      fn_school_year: { Args: { p_ts: string; p_tz: string }; Returns: number };
      fn_school_year_rollover: {
        Args: {
          p_actor: string;
          p_pending?: Json;
          p_rows: Json;
          p_tenant: string;
          p_to_year: number;
        };
        Returns: {
          assigned_count: number;
          graduated_count: number;
          promoted_count: number;
          skipped_count: number;
        }[];
      };
      fn_selfeval_claim_step: {
        Args: {
          p_profile_id: string;
          p_session_id: string;
          p_stale_seconds?: number;
          p_step: string;
        };
        Returns: Json;
      };
      fn_selfeval_claim_upload: {
        Args: { p_cap?: number; p_profile_id: string; p_session_id: string };
        Returns: Json;
      };
      fn_selfeval_finalize: {
        Args: {
          p_char_count: Json;
          p_profile_id: string;
          p_promoted: Json;
          p_score: number;
          p_sections: Json;
          p_session_id: string;
        };
        Returns: Json;
      };
      fn_selfeval_finish_step: {
        Args: {
          p_extra_attempts?: number;
          p_issues?: Json;
          p_ok: boolean;
          p_patch?: Json;
          p_profile_id: string;
          p_session_id: string;
          p_step: string;
        };
        Returns: boolean;
      };
      fn_selfeval_terminate_session: {
        Args: {
          p_profile_id: string;
          p_reason: string;
          p_session_id: string;
          p_step: string;
        };
        Returns: Json;
      };
      fn_service_coupon_list: {
        Args: { p_time_zone: string; p_user_id: string };
        Returns: {
          claimed: boolean;
          coupon_id: string;
          service_months: number;
          service_program_key: string;
          service_sessions: number;
          student_id: string;
          student_name: string;
          title: string;
          valid_until: string;
        }[];
      };
      fn_set_counsel_status: {
        Args: {
          p_changed_by: string;
          p_school_year: number;
          p_status: string;
          p_student_id: string;
          p_tenant_id: string;
        };
        Returns: {
          current_status: string;
          previous_status: string;
          status_changed_at: string;
        }[];
      };
      fn_set_my_tenant: {
        Args: { p_code: string };
        Returns: {
          name: string;
          tenant_id: string;
        }[];
      };
      fn_set_refund_amount: {
        Args: {
          p_amount: number;
          p_card?: boolean;
          p_provider_cap?: number;
          p_reason?: string;
          p_refund_request_id: number;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_set_system_refund_account: {
        Args: {
          p_account_parent_named?: boolean;
          p_refund_account: string;
          p_refund_bank: string;
          p_refund_holder: string;
          p_refund_request_id: number;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_settlement_days: {
        Args: { p_from: string; p_to: string; p_tz: string };
        Returns: {
          closed_at: string;
          discount_amount: number;
          net_amount: number;
          paid_amount: number;
          refund_amount: number;
          sale_amount: number;
          settlement_date: string;
        }[];
      };
      fn_settlement_money: {
        Args: { p_tz: string };
        Returns: {
          discount_amount: number;
          natural_day: string;
          order_item_id: number;
          paid_amount: number;
          refund_amount: number;
          sale_amount: number;
          saved_day: string;
        }[];
      };
      fn_settlement_open_months: {
        Args: { p_tz: string };
        Returns: {
          m: string;
        }[];
      };
      fn_settlement_payment_days: {
        Args: { p_from: string; p_to: string; p_tz: string };
        Returns: {
          closed: boolean;
          counted_on: string;
          order_item_id: number;
        }[];
      };
      fn_signup_tenant_lookup: {
        Args: { p_code: string; p_ip: string };
        Returns: {
          id: string;
          name: string;
          org_type: string;
        }[];
      };
      fn_signup_time_zone: { Args: { p_user_id: string }; Returns: string };
      fn_start_cash_refund: {
        Args: {
          p_refund_account: string;
          p_refund_bank: string;
          p_refund_holder: string;
          p_refund_request_id: number;
        };
        Returns: {
          account_parent_named: boolean;
          adjust_reason: string | null;
          admin_memo: string | null;
          amount: number;
          approval_reject_reason: string | null;
          approval_responded_at: string | null;
          approval_status: string;
          bundle_return_amount: number | null;
          card_bill_paid_on: string | null;
          card_cancel_refused_at: string | null;
          card_sent_amount: number | null;
          cash_pending_at: string | null;
          company_fault: boolean;
          completed_at: string | null;
          coupon_restored_at: string | null;
          created_at: string;
          created_by_system: boolean;
          gross_amount: number | null;
          id: number;
          late_compensation: Json | null;
          needs_review: boolean;
          order_id: string;
          order_item_id: number | null;
          order_item_ids: number[] | null;
          order_name: string | null;
          parent_profile_id: string | null;
          policy_code: string | null;
          processed_by: string | null;
          quote: Json | null;
          quoted_amount: number | null;
          reason: string | null;
          refund_account: string | null;
          refund_account_rejected_at: string | null;
          refund_account_rejections: number;
          refund_bank: string | null;
          refund_holder: string | null;
          refund_method: string | null;
          reject_reason: string | null;
          requested_by: string;
          status: string;
          student_profile_id: string;
          terms_version: string;
          toss_cancel: Json | null;
          transfer_proof: string | null;
          user_id: string;
          within_withdrawal: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "refund_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fn_student_can_pay_alone: {
        Args: { p_student_id: string };
        Returns: boolean;
      };
      fn_student_parent: {
        Args: Record<PropertyKey, never>;
        Returns: {
          link_id: string;
          link_status: string;
          linked_at: string;
          parent_name: string;
          parent_profile_id: string;
        }[];
      };
      fn_student_signup: {
        Args: {
          p_agree_db_transfer?: boolean;
          p_agree_marketing: boolean;
          p_agree_privacy: boolean;
          p_agree_privacy_additional?: boolean;
          p_agree_service: boolean;
          p_birth_date: string;
          p_class_name: string;
          p_email: string;
          p_gender: string;
          p_grade: string;
          p_group_name: string;
          p_guardian_consent: boolean;
          p_guardian_name: string;
          p_guardian_phone: string;
          p_guardian_relation: string;
          p_identity_request_id: string;
          p_name: string;
          p_number: number;
          p_phone: string;
          p_tenant_id: string;
          p_user_id: string;
          p_username: string;
        };
        Returns: Json;
      };
      fn_sync_program_access_cache: {
        Args: {
          p_empty_payment_status?: string;
          p_profile_id: string;
          p_program_key: string;
        };
        Returns: Json;
      };
      fn_take_ip_attempt: {
        Args: {
          p_ip: string;
          p_max: number;
          p_scope: string;
          p_window_seconds: number;
        };
        Returns: undefined;
      };
      fn_teacher_attach_account: {
        Args: {
          p_login_id: string;
          p_profile_id: string;
          p_teacher_id: string;
          p_temp_hash: string;
        };
        Returns: undefined;
      };
      fn_teacher_import_chunk_claim: {
        Args: {
          p_actor: string;
          p_chunk_index: number;
          p_payload_hash: string;
          p_proxy_session: string;
          p_request_id: string;
          p_tenant: string;
          p_total_rows: number;
        };
        Returns: {
          outcome: string;
          run_id: string;
        }[];
      };
      fn_teacher_import_move_class: {
        Args: { p_class_id: string; p_teacher_id: string };
        Returns: undefined;
      };
      fn_teacher_issue_claim: {
        Args: { p_teacher_id: string; p_tenant: string };
        Returns: string;
      };
      fn_teacher_password_set: {
        Args: { p_teacher_id: string; p_tenant: string };
        Returns: undefined;
      };
      fn_teacher_register: {
        Args: {
          p_actor: string;
          p_classes: Json;
          p_email?: string;
          p_landline?: string;
          p_name: string;
          p_phone: string;
          p_position?: string;
          p_role: string;
          p_tenant_id: string;
        };
        Returns: {
          teacher_id: string;
          verdict: string;
        }[];
      };
      fn_teacher_reissue_claim: {
        Args: { p_teacher_id: string; p_tenant: string };
        Returns: string;
      };
      fn_teacher_reissue_release: {
        Args: { p_teacher_id: string };
        Returns: undefined;
      };
      fn_teacher_set_status: {
        Args: {
          p_actor: string;
          p_status: string;
          p_teacher_id: string;
          p_tenant: string;
        };
        Returns: string;
      };
      fn_teacher_soft_delete: {
        Args: { p_actor: string; p_teacher_ids: string[]; p_tenant: string };
        Returns: {
          active_students: number;
          profile_id: string;
          teacher_id: string;
        }[];
      };
      fn_tenant_code_resolve_for: {
        Args: { p_code: string; p_user: string };
        Returns: string;
      };
      fn_tenant_matches: {
        Args: { p_parent: string; p_student: string; p_tenant_id: string };
        Returns: boolean;
      };
      fn_tenant_usage_state: {
        Args: { p_profile: string; p_program_key: string };
        Returns: {
          allowed: boolean;
          deny_reason: string;
          month_limit: number;
          month_remaining: number;
          month_resets_on: string;
          month_used: number;
          term_limit: number;
          term_remaining: number;
          term_resets_on: string;
          term_used: number;
        }[];
      };
      fn_test_payment_held: {
        Args: { p_is_test_payment: boolean };
        Returns: boolean;
      };
      fn_usable_coupons:
        | {
            Args: { p_student_profile_id?: string; p_subtotal?: number };
            Returns: {
              discount_amount: number;
              eligible: boolean;
              id: string;
              is_active: boolean;
              min_amount: number;
              owner_is_student: boolean;
              owner_profile_id: string;
              reason: string;
              title: string;
              valid_until: string;
            }[];
          }
        | {
            Args: {
              p_order_id?: string;
              p_student_profile_id?: string;
              p_subtotal?: number;
            };
            Returns: {
              discount_amount: number;
              eligible: boolean;
              id: string;
              is_active: boolean;
              min_amount: number;
              owner_is_student: boolean;
              owner_profile_id: string;
              reason: string;
              title: string;
              valid_until: string;
            }[];
          };
      fn_user_has_password: { Args: { p_user_id: string }; Returns: boolean };
      fn_void_coupon_redemption: {
        Args: { p_reason?: string; p_redemption_id: number };
        Returns: {
          code_id: string | null;
          coupon_id: string;
          created_at: string;
          discount_amount: number;
          grant_id: string | null;
          id: number;
          order_id: string | null;
          order_item_ids: number[] | null;
          org_code_id: string | null;
          student_id: string | null;
          user_id: string | null;
          void_reason: string | null;
          voided_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "coupon_redemptions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      generate_link_code_string: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      increment_board_view: {
        Args: { p_id: string; p_source: string; p_tz: string };
        Returns: number;
      };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_email_available: { Args: { check_email: string }; Returns: boolean };
      is_username_available: {
        Args: { check_username: string };
        Returns: boolean;
      };
      is_winning_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      issue_student_link_code: {
        Args: { p_student_id: string };
        Returns: string;
      };
      match_student_performance_sessions: {
        Args: {
          filter_profile_id: string;
          match_count?: number;
          match_threshold?: number;
          query_embedding: string;
        };
        Returns: {
          career_goal: string;
          created_at: string;
          grade_label: string;
          session_id: string;
          similarity: number;
          subject: string;
          subject_group: string;
          summary_text: string;
          topic_title: string;
        }[];
      };
      match_winning_suhaeng_all_subjects: {
        Args: {
          filter_grade?: string;
          filter_knowledge_type: string;
          filter_subject?: string;
          match_count?: number;
          match_threshold?: number;
          query_embedding: string;
        };
        Returns: {
          career_field: string;
          content: string;
          grade: string;
          id: string;
          knowledge_type: string;
          memo: string;
          similarity: number;
          source: string;
          source_link: string;
          subject: string;
          title: string;
        }[];
      };
      match_winning_suhaeng_hybrid: {
        Args: {
          filter_grade?: string;
          filter_knowledge_type: string;
          filter_subject?: string;
          full_text_weight?: number;
          match_count?: number;
          match_threshold?: number;
          query_embedding: string;
          query_keywords: string;
          rrf_k?: number;
          semantic_weight?: number;
        };
        Returns: {
          career_field: string;
          content: string;
          grade: string;
          id: string;
          keyword_rank: number;
          keyword_score: number;
          knowledge_type: string;
          memo: string;
          rrf_score: number;
          semantic_rank: number;
          similarity: number;
          source: string;
          source_link: string;
          subject: string;
          title: string;
        }[];
      };
      performance_owns_session: {
        Args: { p_session_id: string };
        Returns: boolean;
      };
      reissue_link_code: { Args: Record<PropertyKey, never>; Returns: Json };
      request_parent_link: { Args: { p_code: string }; Returns: Json };
      respond_parent_link: {
        Args: { p_approve: boolean; p_link_id: string };
        Returns: Json;
      };
      reverse_growth_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_report_id: string };
        Returns: Json;
      };
      reverse_inquiry_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      reverse_selfeval_credit: {
        Args: { p_profile_id: string; p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      revoke_parent_link: { Args: { p_link_id: string }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
