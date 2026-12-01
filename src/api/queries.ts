// Queries y construccion de variables, sin dependencias de VS Code.
// Vive aparte para poder verificarlas contra la API real desde scripts/.

export const QUESTION_QUERY = `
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

export const USER_STATUS_QUERY = `
query globalData {
  userStatus { isSignedIn username }
}`;

export const DAILY_QUERY = `
query questionOfToday {
  activeDailyCodingChallengeQuestion {
    date
    link
    question { titleSlug title questionId difficulty }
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
 * Por eso nunca se envia undefined: el caso sin busqueda usa `{}`.
 */
export function listProblemsVariables(
  skip: number,
  limit: number,
  search?: string,
): ProblemListVariables {
  const term = search?.trim();
  return {
    categorySlug: '',
    limit,
    skip,
    filters: term ? { searchKeywords: term } : {},
  };
}
