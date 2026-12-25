export type BakaSeries = { owner_id: string, id: number, title: string, kind: string, rating: string, tags: string[], cover: string | null, mu: string | null, chapters: number | null, popularity: number | null }

export type ReadingEntry = {
  id: string
  user_id: string
  mangaupdates_id: string | null
  mangabaka_id: number | null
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
  'mangabaka_id' | 'mangaupdates_id' | 'manual_title' | 'last_read_chapter' | 'reading_url' |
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
      baka_dismissals: {
        Row: { user_id: string, series_id: number }
        Insert: { user_id: string, series_id: number }
        Update: never
        Relationships: []
      }
      baka_catalog: { Row: BakaSeries, Insert: never, Update: never, Relationships: [] }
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
    Functions: {
      baka_library: { Args: Record<never, never>, Returns: { entry_id: string, title: string, cover: string | null, chapters: number | null, rating: string }[] }
      baka_discover: { Args: { search_text: string, selected_tags: string[], adult: boolean, recommend: boolean, page_number: number }, Returns: BakaSeries[] }
      baka_tags: { Args: { adult: boolean }, Returns: string[] }
    }
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}

