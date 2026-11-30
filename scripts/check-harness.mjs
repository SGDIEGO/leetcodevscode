// Verificacion del generador de harness sin abrir VS Code.
// Uso: npx tsc && node scripts/check-harness.mjs
//
// Los datos imitan la API real: `exampleTestcaseList` solo trae entradas y la
// salida esperada vive en el HTML del enunciado.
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

const CPP_SNIPPET = `#include <bits/stdc++.h>
using namespace std;

class Solution {
public:
    
};`;

function example(input, output, explanation = '') {
  return `<p><strong class="example">Example:</strong></p>
<pre>
<strong>Input:</strong> ${input}
<strong>Output:</strong> ${output}
${explanation ? `<strong>Explanation:</strong> ${explanation}\n` : ''}</pre>`;
}

function question({ id, title, slug, meta, examples, content, snippet = CPP_SNIPPET }) {
  return {
    questionId: id,
    title,
    titleSlug: slug,
    difficulty: 'Easy',
    content,
    hints: [],
    isPaidOnly: false,
    topicTags: [],
    codeSnippets: [{ lang: 'C++', langSlug: 'cpp', code: snippet }],
    metaData: JSON.stringify(meta),
    exampleTestcaseList: examples,
  };
}

const LIST_NODE = `struct ListNode {
    int val;
    ListNode *next;
    ListNode() : val(0), next(nullptr) {}
    ListNode(int x) : val(x), next(nullptr) {}
    ListNode(int x, ListNode *next) : val(x), next(next) {}
};`;

const TREE_NODE = `struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode() : val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
};`;

const CASES = [
  {
    name: 'two-sum (array de enteros)',
    solution: `#include <bits/stdc++.h>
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
};`,
    question: question({
      id: '1',
      title: 'Two Sum',
      slug: 'two-sum',
      meta: {
        name: 'twoSum',
        params: [
          { name: 'nums', type: 'integer[]' },
          { name: 'target', type: 'integer' },
        ],
        return: { type: 'integer[]' },
      },
      examples: ['[2,7,11,15]\n9', '[3,2,4]\n6', '[3,3]\n6'],
      content: [
        example('nums = [2,7,11,15], target = 9', '[0,1]', 'Because nums[0] + nums[1] == 9.'),
        example('nums = [3,2,4], target = 6', '[1,2]'),
        example('nums = [3,3], target = 6', '[0,1]'),
      ].join('\n'),
    }),
  },
  {
    name: 'maximum-depth (TreeNode)',
    solution: `#include <bits/stdc++.h>
using namespace std;
class Solution {
public:
    int maxDepth(TreeNode* root) {
        if (!root) return 0;
        return 1 + max(maxDepth(root->left), maxDepth(root->right));
    }
};`,
    question: question({
      id: '104',
      title: 'Maximum Depth of Binary Tree',
      slug: 'maximum-depth-of-binary-tree',
      meta: {
        name: 'maxDepth',
        params: [{ name: 'root', type: 'TreeNode' }],
        return: { type: 'integer' },
      },
      examples: ['[3,9,20,null,null,15,7]', '[1,null,2]', '[]'],
      content: [
        example('root = [3,9,20,null,null,15,7]', '3'),
        example('root = [1,null,2]', '2'),
        example('root = []', '0'),
      ].join('\n'),
      snippet: `${TREE_NODE}\n\nclass Solution {\npublic:\n    \n};`,
    }),
  },
  {
    name: 'sort-colors (retorno void, in-place)',
    solution: `#include <bits/stdc++.h>
using namespace std;
class Solution {
public:
    void sortColors(vector<int>& nums) {
        sort(nums.begin(), nums.end());
    }
};`,
    question: question({
      id: '75',
      title: 'Sort Colors',
      slug: 'sort-colors',
      meta: {
        name: 'sortColors',
        params: [{ name: 'nums', type: 'integer[]' }],
        return: { type: 'void' },
      },
      examples: ['[2,0,2,1,1,0]', '[2,0,1]'],
      content: [
        example('nums = [2,0,2,1,1,0]', '[0,0,1,1,2,2]'),
        example('nums = [2,0,1]', '[0,1,2]'),
      ].join('\n'),
    }),
  },
  {
    name: 'reverse-linked-list (ListNode)',
    solution: `#include <bits/stdc++.h>
using namespace std;
class Solution {
public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        while (head) {
            ListNode* next = head->next;
            head->next = prev;
            prev = head;
            head = next;
        }
        return prev;
    }
};`,
    question: question({
      id: '206',
      title: 'Reverse Linked List',
      slug: 'reverse-linked-list',
      meta: {
        name: 'reverseList',
        params: [{ name: 'head', type: 'ListNode' }],
        return: { type: 'ListNode' },
      },
      examples: ['[1,2,3,4,5]', '[1,2]', '[]'],
      content: [
        example('head = [1,2,3,4,5]', '[5,4,3,2,1]'),
        example('head = [1,2]', '[2,1]'),
        example('head = []', '[]'),
      ].join('\n'),
      snippet: `${LIST_NODE}\n\nclass Solution {\npublic:\n    \n};`,
    }),
  },
  {
    name: 'boolean y string (isPalindrome)',
    solution: `#include <bits/stdc++.h>
using namespace std;
class Solution {
public:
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
    question: question({
      id: '125',
      title: 'Valid Palindrome',
      slug: 'valid-palindrome',
      meta: {
        name: 'isPalindrome',
        params: [{ name: 's', type: 'string' }],
        return: { type: 'boolean' },
      },
      examples: ['"A man, a plan, a canal: Panama"', '"race a car"', '" "'],
      content: [
        example('s = "A man, a plan, a canal: Panama"', 'true'),
        example('s = "race a car"', 'false'),
        example('s = " "', 'true'),
      ].join('\n'),
    }),
  },
];

function runCase(test) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lc-check-'));
  const solutionPath = path.join(dir, 'solution.cpp');
  writeFileSync(solutionPath, test.solution);

  const harness = generateHarness(test.question, solutionPath.replace(/\\/g, '/'), test.solution);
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
    console.error(`  COMPILACION FALLIDA\n${error.stderr?.toString() ?? error.message}`);
    return false;
  }

  const resultsPath = path.join(dir, 'results.jsonl');
  try {
    execFileSync(exe, [path.join(dir, 'cases.json'), resultsPath], { cwd: dir, stdio: 'pipe' });
  } catch (error) {
    console.error(`  EJECUCION FALLIDA: ${error.message}`);
  }

  const lines = existsSync(resultsPath)
    ? readFileSync(resultsPath, 'utf8').split(/\r?\n/).filter(Boolean)
    : [];
  const results = lines.map((line) => JSON.parse(line));

  let ok = true;
  for (let i = 0; i < harness.caseCount; i++) {
    const result = results.find((r) => r.index === i);
    if (!result) {
      console.log(`  caso ${i + 1}: SIN RESULTADO`);
      ok = false;
      continue;
    }
    if (result.error) {
      console.log(`  caso ${i + 1}: ERROR ${result.error}`);
      ok = false;
      continue;
    }
    const expected = harness.expectations[i];
    if (expected === undefined) {
      console.log(`  caso ${i + 1}: SIN EXPECTATIVA (actual=${result.actual})`);
      ok = false;
      continue;
    }
    const comparison = compareOutputs(result.actual, expected);
    console.log(
      `  caso ${i + 1}: ${comparison.passed ? 'OK' : 'FALLO'}  actual=${result.actual}${
        comparison.passed ? '' : `  esperado=${expected}`
      }`,
    );
    ok = ok && comparison.passed;
  }
  return ok;
}

let allOk = true;
for (const test of CASES) {
  console.log(`\n== ${test.name}`);
  allOk = runCase(test) && allOk;
}

console.log(allOk ? '\nTODO OK' : '\nHAY FALLOS');
process.exit(allOk ? 0 : 1);
