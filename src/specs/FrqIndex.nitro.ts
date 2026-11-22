import { type HybridObject } from 'react-native-nitro-modules'

export interface ContactDocument {
  id: string
  name: string
  email: string
}

export type SearchMode = 'exact' | 'bitap'

export interface SearchResult {
  ids: string[]
  scores: number[]
  searchMs: number
}

export interface FrqIndex
  extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  setThreadCount(threads: number): void
  getThreadCount(): number
  setDocuments(docs: ContactDocument[]): number
  search(
    query: string,
    mode: SearchMode,
    threshold: number,
    limit: number
  ): SearchResult
  docCount(): number
  byteSize(): number
}
