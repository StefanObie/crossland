
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "association": {
                  Row: {
                    "address_name": string,"id": number,"may_be_featured": boolean,"name": string,"responsibility_accepted_at": string | null,"responsibility_accepted_by": string | null,"results_hidden": boolean,"sport": Database["public"]['Enums']["sport"]
                  }
                  ComputedFields: never
                  Insert: {
                    "address_name"?: string,"id"?: never,"may_be_featured"?: boolean,"name": string,"responsibility_accepted_at"?: string | null,"responsibility_accepted_by"?: string | null,"results_hidden"?: boolean,"sport": Database["public"]['Enums']["sport"]
                  }
                  Update: {
                    "address_name"?: string,"id"?: never,"may_be_featured"?: boolean,"name"?: string,"responsibility_accepted_at"?: string | null,"responsibility_accepted_by"?: string | null,"results_hidden"?: boolean,"sport"?: Database["public"]['Enums']["sport"]
                  }
                  Relationships: [
                    
                  ]
                },"association_admin": {
                  Row: {
                    "association_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id": number,"user_id": string
                  }
                  Update: {
                    "association_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "association_admin_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    }
                  ]
                },"athlete": {
                  Row: {
                    "association_id": number,"athlete_no": number,"birth_year": number | null,"first_name": string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"id": number,"last_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id": number,"athlete_no": number,"birth_year"?: number | null,"first_name": string,"full_name"?: never,"gender": Database["public"]['Enums']["gender"],"id"?: never,"last_name": string
                  }
                  Update: {
                    "association_id"?: number,"athlete_no"?: number,"birth_year"?: number | null,"first_name"?: string,"full_name"?: never,"gender"?: Database["public"]['Enums']["gender"],"id"?: never,"last_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "athlete_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor": string,"after": Json | null,"association_id": number | null,"at": string,"before": Json | null,"entity": string,"id": string,"league_id": number | null,"organization_id": number | null,"reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor": string,"after"?: Json | null,"association_id"?: number | null,"at"?: string,"before"?: Json | null,"entity": string,"id"?: string,"league_id"?: number | null,"organization_id"?: number | null,"reason"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"after"?: Json | null,"association_id"?: number | null,"at"?: string,"before"?: Json | null,"entity"?: string,"id"?: string,"league_id"?: number | null,"organization_id"?: number | null,"reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_organization_fkey"
      columns: ["organization_id","association_id"]
isOneToOne: false
      referencedRelation: "organization"
      referencedColumns: ["id","association_id"]
    }
                  ]
                },"call_room_check_in": {
                  Row: {
                    "athlete_no": number,"checked_in_at": string,"checked_in_by": string | null,"league_id": number,"run_heat": number
                  }
                  ComputedFields: never
                  Insert: {
                    "athlete_no": number,"checked_in_at"?: string,"checked_in_by"?: string | null,"league_id": number,"run_heat": number
                  }
                  Update: {
                    "athlete_no"?: number,"checked_in_at"?: string,"checked_in_by"?: string | null,"league_id"?: number,"run_heat"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "call_room_check_in_league_id_athlete_no_fkey"
      columns: ["league_id","athlete_no"]
isOneToOne: true
      referencedRelation: "entry"
      referencedColumns: ["league_id","athlete_no"]
    }
                  ]
                },"default_team_member": {
                  Row: {
                    "organization_id": number,"role": Database["public"]['Enums']["league_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "organization_id": number,"role": Database["public"]['Enums']["league_role"],"user_id": string
                  }
                  Update: {
                    "organization_id"?: number,"role"?: Database["public"]['Enums']["league_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_team_member_organization_id_user_id_fkey"
      columns: ["organization_id","user_id"]
isOneToOne: false
      referencedRelation: "organization_member"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"entry": {
                  Row: {
                    "age_category_code": string,"association_id": number,"athlete_id": number,"athlete_no": number,"league_id": number,"run_heat": number,"swim_heat": number | null,"swim_lane": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "age_category_code": string,"association_id"?: number,"athlete_id"?: number,"athlete_no": number,"league_id": number,"run_heat": number,"swim_heat"?: number | null,"swim_lane"?: number | null
                  }
                  Update: {
                    "age_category_code"?: string,"association_id"?: number,"athlete_id"?: number,"athlete_no"?: number,"league_id"?: number,"run_heat"?: number,"swim_heat"?: number | null,"swim_lane"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "entry_athlete_fkey"
      columns: ["athlete_id","association_id","athlete_no"]
isOneToOne: false
      referencedRelation: "athlete"
      referencedColumns: ["id","association_id","athlete_no"]
    },{
      foreignKeyName: "entry_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"invitation": {
                  Row: {
                    "accepted_at": string | null,"as_first_admin": boolean,"association_id": number | null,"cancelled_at": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"invited_by_email": string,"league_id": number | null,"organization_id": number | null,"role": Database["public"]['Enums']["league_role"] | null,"secret_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"as_first_admin"?: boolean,"association_id"?: number | null,"cancelled_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by": string,"invited_by_email": string,"league_id"?: number | null,"organization_id"?: number | null,"role"?: Database["public"]['Enums']["league_role"] | null,"secret_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"as_first_admin"?: boolean,"association_id"?: number | null,"cancelled_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"invited_by_email"?: string,"league_id"?: number | null,"organization_id"?: number | null,"role"?: Database["public"]['Enums']["league_role"] | null,"secret_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organization"
      referencedColumns: ["id"]
    }
                  ]
                },"league": {
                  Row: {
                    "address_name": string,"association_id": number,"id": number,"league_date": string,"name": string,"organization_id": number,"pool_length_m": number,"results_slug": string | null,"season": number,"visibility": Database["public"]['Enums']["league_visibility"]
                  }
                  ComputedFields: never
                  Insert: {
                    "address_name"?: string,"association_id": number,"id"?: never,"league_date": string,"name": string,"organization_id"?: number,"pool_length_m"?: number,"results_slug"?: string | null,"season": number,"visibility"?: Database["public"]['Enums']["league_visibility"]
                  }
                  Update: {
                    "address_name"?: string,"association_id"?: number,"id"?: never,"league_date"?: string,"name"?: string,"organization_id"?: number,"pool_length_m"?: number,"results_slug"?: string | null,"season"?: number,"visibility"?: Database["public"]['Enums']["league_visibility"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_organization_fkey"
      columns: ["organization_id","association_id"]
isOneToOne: false
      referencedRelation: "organization"
      referencedColumns: ["id","association_id"]
    }
                  ]
                },"league_folder": {
                  Row: {
                    "drive_folder_id": string,"league_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "drive_folder_id": string,"league_id": number
                  }
                  Update: {
                    "drive_folder_id"?: string,"league_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_folder_league_id_fkey"
      columns: ["league_id"]
isOneToOne: true
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"league_race": {
                  Row: {
                    "closed_at": string | null,"closed_by": string | null,"device_id": string | null,"league_id": number,"run_heat": number,"started_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"device_id"?: string | null,"league_id": number,"run_heat": number,"started_at"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"device_id"?: string | null,"league_id"?: number,"run_heat"?: number,"started_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_race_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"league_team_member": {
                  Row: {
                    "association_id": number,"ended_at": string | null,"id": number,"league_id": number,"role": Database["public"]['Enums']["league_role"],"started_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id"?: number,"ended_at"?: string | null,"id"?: never,"league_id": number,"role": Database["public"]['Enums']["league_role"],"started_at"?: string,"user_id": string
                  }
                  Update: {
                    "association_id"?: number,"ended_at"?: string | null,"id"?: never,"league_id"?: number,"role"?: Database["public"]['Enums']["league_role"],"started_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_team_member_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"medal_presentation": {
                  Row: {
                    "age_category_code": string,"gender": Database["public"]['Enums']["gender"],"league_id": number,"podium": NonNullable<Json>,"presented_at": string,"presented_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "age_category_code": string,"gender": Database["public"]['Enums']["gender"],"league_id": number,"podium": NonNullable<Json>,"presented_at"?: string,"presented_by"?: string | null
                  }
                  Update: {
                    "age_category_code"?: string,"gender"?: Database["public"]['Enums']["gender"],"league_id"?: number,"podium"?: NonNullable<Json>,"presented_at"?: string,"presented_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "medal_presentation_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"old_address": {
                  Row: {
                    "address_name": string,"association_id": number,"id": number,"league_id": number | null,"organization_id": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_name": string,"association_id": number,"id"?: never,"league_id"?: number | null,"organization_id"?: number | null
                  }
                  Update: {
                    "address_name"?: string,"association_id"?: number,"id"?: never,"league_id"?: number | null,"organization_id"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "old_address_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "old_address_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "old_address_organization_fkey"
      columns: ["organization_id","association_id"]
isOneToOne: false
      referencedRelation: "organization"
      referencedColumns: ["id","association_id"]
    }
                  ]
                },"operator_note": {
                  Row: {
                    "anchor": number,"author_id": string | null,"body": string,"created_at": string,"device_id": string,"id": string,"league_id": number,"run_heat": number,"screen": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anchor": number,"author_id"?: string | null,"body": string,"created_at": string,"device_id": string,"id": string,"league_id": number,"run_heat": number,"screen": string
                  }
                  Update: {
                    "anchor"?: number,"author_id"?: string | null,"body"?: string,"created_at"?: string,"device_id"?: string,"id"?: string,"league_id"?: number,"run_heat"?: number,"screen"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "operator_note_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"organization": {
                  Row: {
                    "address_name": string,"association_id": number,"id": number,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_name"?: string,"association_id": number,"id"?: never,"name": string
                  }
                  Update: {
                    "address_name"?: string,"association_id"?: number,"id"?: never,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_association_id_fkey"
      columns: ["association_id"]
isOneToOne: false
      referencedRelation: "association"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_member": {
                  Row: {
                    "is_admin": boolean,"organization_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "is_admin"?: boolean,"organization_id": number,"user_id": string
                  }
                  Update: {
                    "is_admin"?: boolean,"organization_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_member_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organization"
      referencedColumns: ["id"]
    }
                  ]
                },"points_table": {
                  Row: {
                    "age_category_code": string,"age_category_label": string,"age_from": number,"age_to": number,"bonus_points_per_year": number,"effective_from": string,"gender": Database["public"]['Enums']["gender"],"run_base_time": string,"run_distance_m": number,"run_points_per_second": number,"season_year": number,"short_course_seconds_per_turn": number,"sort_order": number,"swim_base_time": string,"swim_distance_m": number,"swim_points_per_second": number
                  }
                  ComputedFields: never
                  Insert: {
                    "age_category_code": string,"age_category_label": string,"age_from": number,"age_to": number,"bonus_points_per_year": number,"effective_from": string,"gender": Database["public"]['Enums']["gender"],"run_base_time": string,"run_distance_m": number,"run_points_per_second": number,"season_year": number,"short_course_seconds_per_turn": number,"sort_order": number,"swim_base_time": string,"swim_distance_m": number,"swim_points_per_second": number
                  }
                  Update: {
                    "age_category_code"?: string,"age_category_label"?: string,"age_from"?: number,"age_to"?: number,"bonus_points_per_year"?: number,"effective_from"?: string,"gender"?: Database["public"]['Enums']["gender"],"run_base_time"?: string,"run_distance_m"?: number,"run_points_per_second"?: number,"season_year"?: number,"short_course_seconds_per_turn"?: number,"sort_order"?: number,"swim_base_time"?: string,"swim_distance_m"?: number,"swim_points_per_second"?: number
                  }
                  Relationships: [
                    
                  ]
                },"position_capture": {
                  Row: {
                    "association_id": number,"athlete_id": number | null,"athlete_no": number | null,"author_id": string | null,"device_id": string,"id": string,"league_id": number,"position": number,"run_heat": number,"scanned_at": string,"void_reason": string | null,"voided": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id"?: number,"athlete_id"?: number | null,"athlete_no"?: number | null,"author_id"?: string | null,"device_id": string,"id": string,"league_id": number,"position": number,"run_heat": number,"scanned_at": string,"void_reason"?: string | null,"voided"?: boolean
                  }
                  Update: {
                    "association_id"?: number,"athlete_id"?: number | null,"athlete_no"?: number | null,"author_id"?: string | null,"device_id"?: string,"id"?: string,"league_id"?: number,"position"?: number,"run_heat"?: number,"scanned_at"?: string,"void_reason"?: string | null,"voided"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "position_capture_athlete_fkey"
      columns: ["athlete_id","association_id","athlete_no"]
isOneToOne: false
      referencedRelation: "athlete"
      referencedColumns: ["id","association_id","athlete_no"]
    },{
      foreignKeyName: "position_capture_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"reconciliation_row": {
                  Row: {
                    "athlete_no": number | null,"league_id": number,"position_capture_id": string | null,"row_no": number,"run_heat": number,"run_time": string | null,"status": string,"time_capture_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "athlete_no"?: number | null,"league_id": number,"position_capture_id"?: string | null,"row_no": number,"run_heat": number,"run_time"?: string | null,"status"?: string,"time_capture_id"?: string | null
                  }
                  Update: {
                    "athlete_no"?: number | null,"league_id"?: number,"position_capture_id"?: string | null,"row_no"?: number,"run_heat"?: number,"run_time"?: string | null,"status"?: string,"time_capture_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reconciliation_row_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reconciliation_row_position_capture_id_fkey"
      columns: ["position_capture_id"]
isOneToOne: false
      referencedRelation: "position_capture"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reconciliation_row_time_capture_id_fkey"
      columns: ["time_capture_id"]
isOneToOne: false
      referencedRelation: "time_capture"
      referencedColumns: ["id"]
    }
                  ]
                },"run_result": {
                  Row: {
                    "association_id": number,"athlete_id": number,"athlete_no": number,"league_id": number,"overridden_by": string | null,"override_reason": string | null,"run_heat": number,"run_time": string | null,"run_time_cs": number | null,"source": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id"?: number,"athlete_id"?: number,"athlete_no": number,"league_id": number,"overridden_by"?: string | null,"override_reason"?: string | null,"run_heat": number,"run_time"?: string | null,"run_time_cs"?: never,"source": string,"status"?: string
                  }
                  Update: {
                    "association_id"?: number,"athlete_id"?: number,"athlete_no"?: number,"league_id"?: number,"overridden_by"?: string | null,"override_reason"?: string | null,"run_heat"?: number,"run_time"?: string | null,"run_time_cs"?: never,"source"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "run_result_athlete_fkey"
      columns: ["athlete_id","association_id","athlete_no"]
isOneToOne: false
      referencedRelation: "athlete"
      referencedColumns: ["id","association_id","athlete_no"]
    },{
      foreignKeyName: "run_result_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"swim_call_room_check_in": {
                  Row: {
                    "athlete_no": number,"checked_in_at": string,"checked_in_by": string | null,"league_id": number,"swim_heat": number
                  }
                  ComputedFields: never
                  Insert: {
                    "athlete_no": number,"checked_in_at"?: string,"checked_in_by"?: string | null,"league_id": number,"swim_heat": number
                  }
                  Update: {
                    "athlete_no"?: number,"checked_in_at"?: string,"checked_in_by"?: string | null,"league_id"?: number,"swim_heat"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "swim_call_room_check_in_league_id_athlete_no_fkey"
      columns: ["league_id","athlete_no"]
isOneToOne: true
      referencedRelation: "entry"
      referencedColumns: ["league_id","athlete_no"]
    }
                  ]
                },"swim_folder": {
                  Row: {
                    "association_id": number,"drive_folder_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id": number,"drive_folder_id": string
                  }
                  Update: {
                    "association_id"?: number,"drive_folder_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "swim_folder_association_id_fkey"
      columns: ["association_id"]
isOneToOne: true
      referencedRelation: "association"
      referencedColumns: ["id"]
    }
                  ]
                },"swim_result": {
                  Row: {
                    "association_id": number,"athlete_id": number,"athlete_no": number,"distance_m": number | null,"event_no": number,"heat": number,"lane": number,"league_id": number,"needs_review": boolean,"overridden_by": string | null,"override_reason": string | null,"place": number | null,"source": string,"source_line": string | null,"status": string,"swim_time": string | null,"swim_time_cs": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "association_id"?: number,"athlete_id"?: number,"athlete_no": number,"distance_m"?: number | null,"event_no": number,"heat": number,"lane": number,"league_id": number,"needs_review"?: boolean,"overridden_by"?: string | null,"override_reason"?: string | null,"place"?: number | null,"source": string,"source_line"?: string | null,"status"?: string,"swim_time"?: string | null,"swim_time_cs"?: never
                  }
                  Update: {
                    "association_id"?: number,"athlete_id"?: number,"athlete_no"?: number,"distance_m"?: number | null,"event_no"?: number,"heat"?: number,"lane"?: number,"league_id"?: number,"needs_review"?: boolean,"overridden_by"?: string | null,"override_reason"?: string | null,"place"?: number | null,"source"?: string,"source_line"?: string | null,"status"?: string,"swim_time"?: string | null,"swim_time_cs"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "swim_result_athlete_fkey"
      columns: ["athlete_id","association_id","athlete_no"]
isOneToOne: false
      referencedRelation: "athlete"
      referencedColumns: ["id","association_id","athlete_no"]
    },{
      foreignKeyName: "swim_result_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                },"time_capture": {
                  Row: {
                    "author_id": string | null,"captured_at": string,"device_id": string,"elapsed_time": string,"id": string,"is_placeholder": boolean,"league_id": number,"run_heat": number,"seq": number,"void_reason": string | null,"voided": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"captured_at": string,"device_id": string,"elapsed_time": string,"id": string,"is_placeholder"?: boolean,"league_id": number,"run_heat": number,"seq": number,"void_reason"?: string | null,"voided"?: boolean
                  }
                  Update: {
                    "author_id"?: string | null,"captured_at"?: string,"device_id"?: string,"elapsed_time"?: string,"id"?: string,"is_placeholder"?: boolean,"league_id"?: number,"run_heat"?: number,"seq"?: number,"void_reason"?: string | null,"voided"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_capture_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "league"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "accepting_user": string,"secret_hash_in": string }; Returns: {
              "landing_association_id": number,"landing_league_id": number,"landing_role": Database["public"]['Enums']["league_role"]
            }[]
                           },
"association_admins":
{ Args: { "target_association_id": number }; Returns: {
              "email": string,"user_id": string
            }[]
                           },
"cancel_invitation":
{ Args: { "invitation_id": string }; Returns: undefined
                           },
"change_address":
{ Args: { "level": string,"new_address_name": string,"target_id": number }; Returns: string
                           },
"check_in_late_entry":
{ Args: { "target_athlete_no": number,"target_league_id": number,"target_run_heat": number }; Returns: undefined
                           },
"correct_athlete_age":
{ Args: { "age": number,"target_association_id": number,"target_athlete_no": number }; Returns: (number)[]
                           },
"create_association":
{ Args: { "association_name": string,"association_sport": Database["public"]['Enums']["sport"],"responsibility_accepted": boolean }; Returns: number
                           },
"featured_league":
{ Args: Record<PropertyKey, never>; Returns: {
              "league_date": string,"name": string,"organization_name": string,"results_slug": string
            }[]
                           },
"invite_first_admin":
{ Args: { "check_only"?: boolean,"invitee_email": string,"inviter_id": string,"new_organization_name": string,"new_secret_hash": string,"target_association_id": number,"target_organization_id": number }; Returns: boolean
                           },
"latest_age_categories":
{ Args: { "athlete_nos": (number)[],"target_association_id": number }; Returns: {
              "age_category_code": string,"athlete_no": number
            }[]
                           },
"league_medals":
{ Args: { "target_league_id": number }; Returns: Json
                           },
"league_results":
{ Args: { "slug": string }; Returns: Json
                           },
"leagues_without_role":
{ Args: { "target_association_id": number }; Returns: {
              "league_date": string,"name": string,"organization_name": string
            }[]
                           },
"my_pending_invitations":
{ Args: Record<PropertyKey, never>; Returns: {
              "expires_at": string,"organization_name": string
            }[]
                           },
"organization_members":
{ Args: { "target_organization_id": number }; Returns: {
              "email": string,"is_admin": boolean,"user_id": string
            }[]
                           },
"remove_association_admin":
{ Args: { "removed_user_id": string,"target_association_id": number }; Returns: undefined
                           },
"remove_member":
{ Args: { "member_user_id": string,"target_organization_id": number }; Returns: undefined
                           },
"reopen_heat":
{ Args: { "reason": string,"target_league_id": number,"target_run_heat": number }; Returns: undefined
                           },
"save_athlete_ages":
{ Args: { "ages": Json,"target_association_id": number,"year_taken": number }; Returns: number
                           },
"save_reconciliation":
{ Args: { "late_entries"?: Json,"reconciliation": Json,"target_league_id": number,"target_run_heat": number }; Returns: string
                           },
"send_invitation":
{ Args: { "invited_association_id"?: number,"invitee_email": string,"invitee_league_id": number,"invitee_role": Database["public"]['Enums']["league_role"],"inviter_id": string,"new_secret_hash": string,"target_organization_id": number }; Returns: string
                           },
"set_late_entry_age":
{ Args: { "age": number,"target_athlete_no": number,"target_league_id": number }; Returns: (number)[]
                           },
"set_member_admin":
{ Args: { "make_admin": boolean,"member_user_id": string,"target_organization_id": number }; Returns: undefined
                           },
"set_pool_length":
{ Args: { "length_m": number,"target_league_id": number }; Returns: undefined
                           }
          }
          Enums: {
            "gender": "M"|"F","league_role": "official"|"timekeeper"|"placer"|"caller","league_visibility": "public"|"protected"|"private","sport": "biathlon"|"cross_country"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "gender": ["M", "F"],"league_role": ["official", "timekeeper", "placer", "caller"],"league_visibility": ["public", "protected", "private"],"sport": ["biathlon", "cross_country"]
          }
        }
} as const
