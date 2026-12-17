/** 与编排网关 /api/* 的契约类型，字段与 Java DTO 一一对应。 */

export interface Plan {
  requirement: string
  policy: string
  attributes: string[]
  plaintext: string
  needsClarification: boolean
  questions: string[]
  explanation: string
  latencyMs: number
}

export interface Citation {
  ref: number
  docId: string
  title: string
  section: string
  source: string
  score: number
  text?: string
}

export interface QaResult {
  question: string
  answer: string
  refused: boolean
  reason?: string | null
  citations: Citation[]
  retrievedCount?: number
  latencyMs?: number
  error?: string
}

export interface CodeFile {
  name: string
  content: string
}

export interface Generated {
  status: string
  stage: string
  files: CodeFile[]
  message: string
}

export interface Execution {
  compilation: string
  execution: string
  outcome: string
  cleanup: string
  message: string
}

export interface CaTask {
  id: string
  requirement: string
  policy: string
  plaintext: string
  expiresAt: string
}

export interface CodegenResult {
  task?: CaTask
  generated?: Generated
  execution?: Execution
  error?: string
}

export interface OrchestrateResult {
  stage: 'done' | 'clarify' | 'error'
  plan?: Plan
  qa?: QaResult
  codegen?: CodegenResult
  questions?: string[]
  error?: string
  totalMs?: number
}

export interface HealthState {
  gateway?: string
  rag?: { status?: string; points?: number; error?: string }
  codegen?: { reachable?: boolean; status?: number }
}
