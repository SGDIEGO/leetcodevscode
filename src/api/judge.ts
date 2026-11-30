import { request } from './base';
import type { JudgeResult } from './types';

const POLL_INTERVAL_MS = 750;
const POLL_MAX_ATTEMPTS = 40;

interface CheckResponse {
  state: string;
  status_code?: number;
  status_msg?: string;
  compile_error?: string;
  full_compile_error?: string;
  runtime_error?: string;
  full_runtime_error?: string;
  code_output?: string;
  std_output?: string;
  expected_output?: string;
  last_testcase?: string;
  total_correct?: number;
  total_testcases?: number;
  status_runtime?: string;
  status_memory?: string;
}

function toResult(res: CheckResponse): JudgeResult {
  return {
    state: res.state,
    statusMsg: res.status_msg ?? (res.status_code === 10 ? 'Accepted' : 'Desconocido'),
    accepted: res.status_code === 10,
    totalCorrect: res.total_correct ?? 0,
    totalTestcases: res.total_testcases ?? 0,
    compileError: res.full_compile_error || res.compile_error || undefined,
    runtimeError: res.full_runtime_error || res.runtime_error || undefined,
    codeOutput: res.code_output || undefined,
    stdOutput: res.std_output || undefined,
    expectedOutput: res.expected_output || undefined,
    lastTestcase: res.last_testcase || undefined,
    runtime: res.status_runtime || undefined,
    memory: res.status_memory || undefined,
  };
}

async function poll(id: string): Promise<JudgeResult> {
  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
    const res = await request<CheckResponse>(`/submissions/detail/${id}/check/`);
    if (res.state === 'SUCCESS') {
      return toResult(res);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error('LeetCode no devolvio el veredicto a tiempo. Intenta de nuevo.');
}

/** "Ejecutar" en LeetCode: corre los ejemplos contra el juez real. */
export async function runRemote(
  slug: string,
  questionId: string,
  code: string,
  dataInput: string,
): Promise<JudgeResult> {
  const res = await request<{ interpret_id: string }>(`/problems/${slug}/interpret_solution/`, {
    body: {
      lang: 'cpp',
      question_id: questionId,
      typed_code: code,
      data_input: dataInput,
    },
  });
  if (!res.interpret_id) {
    throw new Error('LeetCode no devolvio un identificador de ejecucion.');
  }
  return poll(res.interpret_id);
}

/** "Enviar": corre los tests ocultos y devuelve el veredicto definitivo. */
export async function submitRemote(
  slug: string,
  questionId: string,
  code: string,
): Promise<JudgeResult> {
  const res = await request<{ submission_id: string }>(`/problems/${slug}/submit/`, {
    body: {
      lang: 'cpp',
      question_id: questionId,
      typed_code: code,
    },
  });
  if (!res.submission_id) {
    throw new Error('LeetCode no devolvio un identificador de envio.');
  }
  return poll(res.submission_id);
}
