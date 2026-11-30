import { JsonStore } from '../cache/store';
import { request } from './base';
import type { ProblemPage, Question } from './types';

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

const QUESTION_QUERY = `
query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId
    title
    titleSlug
    difficulty
    content
    hints
    exampleTestcaseList
    metaData
    isPaidOnly
    topicTags { name slug }
    codeSnippets { lang langSlug code }
  }
}`;

const PROBLEM_LIST_QUERY = `
query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
  problemsetQuestionList: questionList(
    categorySlug: $categorySlug
    limit: $limit
    skip: $skip
    filters: $filters
  ) {
    total: totalNum
    questions: data {
      frontendQuestionId: questionFrontendId
      title
      titleSlug
      difficulty
      acRate
      isPaidOnly
      topicTags { name slug }
    }
  }
}`;

const USER_STATUS_QUERY = `
query globalData {
  userStatus { isSignedIn username }
}`;

const DAILY_QUERY = `
query questionOfToday {
  activeDailyCodingChallengeQuestion {
    date
    link
    question { titleSlug title frontendQuestionId difficulty }
  }
}`;

export async function getQuestion(slug: string, force = false): Promise<Question> {
  const key = `question-${slug}`;
  if (!force) {
    const cached = await store?.read<Question>(key, QUESTION_TTL);
    if (cached) {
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
  search?: string,
): Promise<ProblemPage> {
  const filters = search ? { searchKeywords: search } : undefined;
  const data = await gql<{ problemsetQuestionList: ProblemPage }>(PROBLEM_LIST_QUERY, {
    categorySlug: '',
    limit,
    skip,
    filters,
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
    frontendQuestionId: string;
    difficulty: string;
  };
}

export async function getDailyChallenge(): Promise<DailyChallenge> {
  const data = await gql<{ activeDailyCodingChallengeQuestion: DailyChallenge }>(DAILY_QUERY);
  return data.activeDailyCodingChallengeQuestion;
}
