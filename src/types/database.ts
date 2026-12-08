export type ReadingEntry = {
  id: string
  user_id: string
  mangaupdates_id: string | null
  manual_title: string | null
  last_read_chapter: number
  reading_url: string | null
  created_at: string | null
  last_read_at: string | null
  last_updated_when_last_read: string | null
  manual_latest_chapter: number | null
  manual_latest_checked_at: string | null
  updated_at: string
}

export type EditableReadingEntry = Partial<Pick<ReadingEntry,
  'mangaupdates_id' | 'manual_title' | 'last_read_chapter' | 'reading_url' |
  'last_read_at' | 'last_updated_when_last_read' | 'manual_latest_chapter' |
  'manual_latest_checked_at'
>>

export type SourceSnapshot = {
  entry_id: string
  provider: string
  external_id: string
  title: string
  cover: string | null
  highest_chapter: number | null
  release_chapter: number | null
  released_at: string | null
  metadata_updated_at: string | null
  fetched_at: string
}

export type Database = {
  public: {
    Tables: {
      tracker_source_snapshots: {
        Row: SourceSnapshot
        Insert: never
        Update: never
        Relationships: []
      }
      reading_tracker: {
        Row: ReadingEntry
        Insert: Pick<ReadingEntry, 'user_id'> & EditableReadingEntry &
          ({ mangaupdates_id: string } | { manual_title: string })
        Update: EditableReadingEntry
        Relationships: []
      }
    }
    Views: Record<never, never>
    Functions: Record<never, never>
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}

