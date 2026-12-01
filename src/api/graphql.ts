import { JsonStore } from '../cache/store';
import { request } from './base';
import {
  DAILY_QUERY,
  PROBLEM_LIST_QUERY,
  PROBLEM_TAGS_QUERY,
  QUESTION_QUERY,
  USER_STATUS_QUERY,
  listProblemsVariables,
} from './queries';
import type { ProblemFilters, ProblemPage, Question, TopicTag } from './types';

const QUESTION_TTL = 30 * 24 * 60 * 60 * 1000;

let store: JsonStore | undefined;

export function initGraphql(storage: JsonStore): void {
  store = storage;
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const payload = await request<{ data?: T; errors?: { message: string }[] }>('/graphql/', {
    body: { query, variables },
    allowAnonymous: true,
  });
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((e) => e.message).join('; '));
  }
  if (!payload.data) {
    throw new Error('LeetCode devolvio una respuesta GraphQL vacia.');
  }
  return payload.data;
}

export async function getQuestion(slug: string, force = false): Promise<Question> {
  // v2: las entradas anteriores no traen questionFrontendId; sin esto se
  // mostraria "undefined. Titulo" hasta que caducara la cache (30 dias).
  const key = `question-v2-${slug}`;
  if (!force) {
    const cached = await store?.read<Question>(key, QUESTION_TTL);
    if (cached?.questionFrontendId) {
      return cached;
    }
  }

  const data = await gql<{ question: Question | null }>(QUESTION_QUERY, { titleSlug: slug });
  if (!data.question) {
    throw new Error(`No existe el problema "${slug}".`);
  }
  await store?.write(key, data.question);
  return data.question;
}

export async function listProblems(
  skip: number,
  limit: number,
  filters: ProblemFilters = {},
): Promise<ProblemPage> {
  const data = await gql<{ problemsetQuestionList: ProblemPage }>(
    PROBLEM_LIST_QUERY,
    listProblemsVariables(skip, limit, filters) as unknown as Record<string, unknown>,
  );
  return data.problemsetQuestionList;
}

export interface ProblemTagsPage {
  total: number;
  questions: { topicTags: TopicTag[] }[];
}

/** Pagina el listado completo pidiendo solo los topicTags (catalogo de temas). */
export async function listProblemTags(skip: number, limit: number): Promise<ProblemTagsPage> {
  const data = await gql<{ problemsetQuestionList: ProblemTagsPage }>(PROBLEM_TAGS_QUERY, {
    skip,
    limit,
  });
  return data.problemsetQuestionList;
}

export async function getUserStatus(): Promise<{ isSignedIn: boolean; username?: string }> {
  const data = await gql<{ userStatus: { isSignedIn: boolean; username?: string } }>(
    USER_STATUS_QUERY,
  );
  return data.userStatus;
}

export interface DailyChallenge {
  date: string;
  link: string;
  question: {
    titleSlug: string;
    title: string;
    questionId: string;
    questionFrontendId: string;
    difficulty: string;
  };
}

export async function getDailyChallenge(): Promise<DailyChallenge> {
  const data = await gql<{ activeDailyCodingChallengeQuestion: DailyChallenge }>(DAILY_QUERY);
  return data.activeDailyCodingChallengeQuestion;
}
