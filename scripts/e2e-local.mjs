// End-to-end del runner local contra datos REALES de la API de LeetCode.
// No necesita sesion: los enunciados son publicos.
//
//   npx tsc && node scripts/e2e-local.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { generateHarness } = require('../out/runner/cpp/harness.js');
const { compareOutputs } = require('../out/runner/compare.js');

const COMPILER = process.env.LC_COMPILER || 'C:\\msys64\\ucrt64\\bin\\g++.exe';
const HARNESS_DIR = path.resolve('lc_harness');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const SOLUTIONS = {
  'two-sum': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int,int> seen;
        for (int i = 0; i < (int)nums.size(); ++i) {
            auto it = seen.find(target - nums[i]);
            if (it != seen.end()) return {it->second, i};
            seen[nums[i]] = i;
        }
        return {};
    }
};`,
  'valid-palindrome': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    bool isPalindrome(string s) {
        int i = 0, j = (int)s.size() - 1;
        while (i < j) {
            while (i < j && !isalnum(s[i])) ++i;
            while (i < j && !isalnum(s[j])) --j;
            if (tolower(s[i]) != tolower(s[j])) return false;
            ++i; --j;
        }
        return true;
    }
};`,
  'maximum-depth-of-binary-tree': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    int maxDepth(TreeNode* root) {
        if (!root) return 0;
        return 1 + max(maxDepth(root->left), maxDepth(root->right));
    }
};`,
  'reverse-linked-list': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        while (head) { ListNode* n = head->next; head->next = prev; prev = head; head = n; }
        return prev;
    }
};`,
  'sort-colors': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    void sortColors(vector<int>& nums) { sort(nums.begin(), nums.end()); }
};`,
  'merge-two-sorted-lists': `#include <bits/stdc++.h>
using namespace std;
class Solution { public:
    ListNode* mergeTwoLists(ListNode* a, ListNode* b) {
        ListNode dummy, *t = &dummy;
        while (a && b) { if (a->val < b->val) { t->next = a; a = a->next; } else { t->next = b; b = b->next; } t = t->next; }
        t->next = a ? a : b;
        return dummy.next;
    }
};`,
};

const QUESTION_QUERY = `query($s:String!){question(titleSlug:$s){
  questionId title titleSlug difficulty content metaData exampleTestcaseList
  codeSnippets{lang langSlug code} topicTags{name slug} hints isPaidOnly }}`;

async function fetchQuestion(slug) {
  const res = await fetch('https://leetcode.com/graphql/', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': UA,
      origin: 'https://leetcode.com',
      referer: 'https://leetcode.com/problemset/all/',
    },
    body: JSON.stringify({ query: QUESTION_QUERY, variables: { s: slug } }),
  });
  const payload = await res.json();
  if (payload.errors) {
    throw new Error(payload.errors.map((e) => e.message).join('; '));
  }
  return payload.data.question;
}

function runCase(question, solution) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lc-e2e-'));
  const solutionPath = path.join(dir, 'solution.cpp');
  writeFileSync(solutionPath, solution);

  const harness = generateHarness(question, solutionPath.replace(/\\/g, '/'), solution);
  writeFileSync(path.join(dir, 'main.cpp'), harness.mainCpp);
  writeFileSync(path.join(dir, 'cases.json'), harness.casesJson);
  writeFileSync(
    path.join(dir, 'lc_harness.hpp'),
    readFileSync(path.join(HARNESS_DIR, 'lc_harness.hpp')),
  );

  const exe = path.join(dir, 'run.exe');
  try {
    execFileSync(COMPILER, ['main.cpp', '-o', exe, '-std=gnu++20', '-O2', '-static'], {
      cwd: dir,
      stdio: 'pipe',
    });
  } catch (error) {
    return { ok: false, detail: `compilacion: ${error.stderr?.toString() ?? error.message}` };
  }

  const resultsPath = path.join(dir, 'results.jsonl');
  try {
    execFileSync(exe, [path.join(dir, 'cases.json'), resultsPath], { cwd: dir, stdio: 'pipe' });
  } catch {
    // puede fallar por timeout o crash; se evalua con los resultados parciales
  }

  const results = existsSync(resultsPath)
    ? readFileSync(resultsPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

  const failures = [];
  for (let i = 0; i < harness.caseCount; i++) {
    const result = results.find((r) => r.index === i);
    if (!result) {
      failures.push(`caso ${i + 1}: sin resultado`);
      continue;
    }
    if (result.error) {
      failures.push(`caso ${i + 1}: ${result.error}`);
      continue;
    }
    const expected = harness.expectations[i];
    if (expected === undefined) {
      failures.push(`caso ${i + 1}: sin expectativa (actual=${result.actual})`);
      continue;
    }
    const comparison = compareOutputs(result.actual, expected);
    if (!comparison.passed) {
      failures.push(`caso ${i + 1}: actual=${result.actual} esperado=${expected}`);
    }
  }

  return { ok: failures.length === 0, detail: failures.join(' | '), cases: harness.caseCount };
}

let allOk = true;
for (const [slug, solution] of Object.entries(SOLUTIONS)) {
  process.stdout.write(`\n== ${slug}\n`);
  try {
    const question = await fetchQuestion(slug);
    const outcome = runCase(question, solution);
    if (outcome.ok) {
      console.log(`   OK  ${outcome.cases} casos`);
    } else {
      console.log(`   FALLO  ${outcome.detail}`);
      allOk = false;
    }
  } catch (error) {
    console.log(`   ERROR  ${error.message}`);
    allOk = false;
  }
}

console.log(allOk ? '\nTODO OK contra datos reales' : '\nHAY FALLOS');
process.exit(allOk ? 0 : 1);
