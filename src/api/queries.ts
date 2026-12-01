// Queries y construccion de variables, sin dependencias de VS Code.
// Vive aparte para poder verificarlas contra la API real desde scripts/.

import type { ProblemFilters } from './types';

export const QUESTION_QUERY = `
query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId
    questionFrontendId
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

export const PROBLEM_LIST_QUERY = `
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

/**
 * Query ligera para construir el catalogo de temas: solo necesitamos los
 * topicTags de cada problema, no el resto de metadatos.
 */
export const PROBLEM_TAGS_QUERY = `
query problemsetTopicTags($limit: Int, $skip: Int) {
  problemsetQuestionList: questionList(
    categorySlug: ""
    limit: $limit
    skip: $skip
    filters: {}
  ) {
    total: totalNum
    questions: data { topicTags { name slug } }
  }
}`;

export const USER_STATUS_QUERY = `
query globalData {
  userStatus { isSignedIn username }
}`;

export const DAILY_QUERY = `
query questionOfToday {
  activeDailyCodingChallengeQuestion {
    date
    link
    question { titleSlug title questionId questionFrontendId difficulty }
  }
}`;

export interface ProblemListVariables {
  categorySlug: string;
  limit: number;
  skip: number;
  filters: Record<string, unknown>;
}

/**
 * `filters` es OBLIGATORIO para el resolver de LeetCode: si se omite (o llega
 * null) falla con "missing 1 required positional argument: 'filters'".
 * Por eso nunca se envia undefined: el caso sin filtros usa `{}`.
 *
 * Los temas se combinan con AND (el problema debe tener todos los slugs).
 */
export function listProblemsVariables(
  skip: number,
  limit: number,
  filters: ProblemFilters = {},
): ProblemListVariables {
  const apiFilters: Record<string, unknown> = {};
  const term = filters.search?.trim();
  if (term) {
    apiFilters.searchKeywords = term;
  }
  if (filters.difficulty) {
    apiFilters.difficulty = filters.difficulty;
  }
  if (filters.tags?.length) {
    apiFilters.tags = filters.tags;
  }

  return {
    categorySlug: '',
    limit,
    skip,
    filters: apiFilters,
  };
}
