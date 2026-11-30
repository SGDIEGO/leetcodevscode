// Valida el contrato con la API de LeetCode antes de confiar en la extension.
//
//   $env:LEETCODE_SESSION="..."
//   node scripts/spike.mjs
//
// Comprueba: sesion, GraphQL, enunciado, ejecucion remota y polling.
const ORIGIN = 'https://leetcode.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const session = process.env.LEETCODE_SESSION;
if (!session) {
  console.error('Falta la variable LEETCODE_SESSION.');
  process.exit(1);
}

function setCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const raw = headers.get('set-cookie');
  return raw ? [raw] : [];
}

async function getCsrf() {
  const res = await fetch(`${ORIGIN}/`, {
    headers: { cookie: `LEETCODE_SESSION=${session}`, 'user-agent': UA, accept: 'text/html' },
  });
  for (const cookie of setCookies(res.headers)) {
    const match = /csrftoken=([^;]+)/.exec(cookie);
    if (match) {
      return match[1];
    }
  }
  throw new Error('No se obtuvo csrftoken');
}

function headers(csrf) {
  return {
    'content-type': 'application/json',
    'user-agent': UA,
    origin: ORIGIN,
    referer: `${ORIGIN}/problemset/all/`,
    cookie: `LEETCODE_SESSION=${session}; csrftoken=${csrf}`,
    'x-csrftoken': csrf,
  };
}

async function gql(csrf, query, variables = {}) {
  const res = await fetch(`${ORIGIN}/graphql/`, {
    method: 'POST',
    headers: headers(csrf),
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error('Cloudflare/login wall: la API devolvio HTML.');
  }
  const payload = JSON.parse(text);
  if (payload.errors) {
    throw new Error(payload.errors.map((e) => e.message).join('; '));
  }
  return payload.data;
}

async function poll(csrf, id) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const res = await fetch(`${ORIGIN}/submissions/detail/${id}/check/`, {
      headers: headers(csrf),
    });
    const data = await res.json();
    if (data.state === 'SUCCESS') {
      return data;
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw new Error('Timeout esperando el veredicto');
}

const SOLUTION = `#include <bits/stdc++.h>
using namespace std;
class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int,int> seen;
        for (int i = 0; i < (int)nums.size(); ++i) {
            auto it = seen.find(target - nums[i]);
            if (it != seen.end()) return {it->second, i};
            seen[nums[i]] = i;
        }
        return {};
    }
};`;

async function main() {
  console.log('1/5  csrftoken...');
  const csrf = await getCsrf();
  console.log(`     ok (${csrf.slice(0, 8)}...)`);

  console.log('2/5  userStatus...');
  const status = await gql(csrf, 'query { userStatus { isSignedIn username } }');
  console.log(`     ${status.userStatus.isSignedIn ? `sesion de ${status.userStatus.username}` : 'NO autenticado'}`);
  if (!status.userStatus.isSignedIn) {
    process.exit(1);
  }

  console.log('3/5  question(two-sum)...');
  const question = await gql(
    csrf,
    'query q($s: String!) { question(titleSlug: $s) { questionId title metaData exampleTestcaseList codeSnippets { langSlug } } }',
    { s: 'two-sum' },
  );
  console.log(`     ${question.question.title} · ${question.question.exampleTestcaseList.length} ejemplos`);
  console.log(`     meta: ${question.question.metaData}`);
  console.log(`     ejemplos: ${JSON.stringify(question.question.exampleTestcaseList)}`);

  console.log('4/5  interpret_solution...');
  const run = await fetch(`${ORIGIN}/problems/two-sum/interpret_solution/`, {
    method: 'POST',
    headers: headers(csrf),
    body: JSON.stringify({
      lang: 'cpp',
      question_id: question.question.questionId,
      typed_code: SOLUTION,
      data_input: question.question.exampleTestcaseList.join('\n'),
    }),
  });
  const runData = await run.json();
  console.log(`     interpret_id=${runData.interpret_id}`);

  console.log('5/5  check...');
  const result = await poll(csrf, runData.interpret_id);
  console.log(
    `     ${result.status_msg} · ${result.total_correct}/${result.total_testcases} · ${result.status_runtime}`,
  );
  if (result.compile_error) {
    console.log(result.full_compile_error);
  }
  if (result.code_output) {
    console.log(`     tu salida: ${result.code_output}`);
  }
  if (result.expected_output) {
    console.log(`     esperado:  ${result.expected_output}`);
  }
}

main().catch((error) => {
  console.error(`\nFALLO: ${error.message}`);
  process.exit(1);
});
