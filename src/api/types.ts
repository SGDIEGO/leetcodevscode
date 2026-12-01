export interface CodeSnippet {
  lang: string;
  langSlug: string;
  code: string;
}

export interface TopicTag {
  name: string;
  slug: string;
}

export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

/** Filtros que se persisten y comparten el arbol y el buscador. */
export interface FilterState {
  difficulty?: Difficulty;
  tags?: string[];
}

/** Filtros que viajan a la API en cada peticion. */
export interface ProblemFilters extends FilterState {
  search?: string;
}

export interface Question {
  /** ID interno: es el que espera el juez en `question_id`. */
  questionId: string;
  /** Numero que muestra LeetCode (puede diferir del interno, p. ej. 1201 vs 1307). */
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: string;
  content: string;
  hints: string[];
  exampleTestcaseList: string[];
  metaData: string;
  codeSnippets: CodeSnippet[];
  topicTags: TopicTag[];
  isPaidOnly: boolean;
}

export interface ProblemSummary {
  frontendQuestionId: string;
  title: string;
  titleSlug: string;
  difficulty: string;
  acRate: number;
  topicTags: TopicTag[];
  isPaidOnly: boolean;
}

export interface ProblemPage {
  total: number;
  questions: ProblemSummary[];
}

export interface MetaParam {
  name: string;
  type: string;
}

export interface MetaData {
  name: string;
  params: MetaParam[];
  return?: { type: string };
  classname?: string;
  constructor?: unknown;
  methods?: unknown;
}

export interface JudgeResult {
  state: string;
  statusMsg: string;
  accepted: boolean;
  totalCorrect: number;
  totalTestcases: number;
  compileError?: string;
  runtimeError?: string;
  codeOutput?: string;
  stdOutput?: string;
  expectedOutput?: string;
  lastTestcase?: string;
  runtime?: string;
  memory?: string;
}
