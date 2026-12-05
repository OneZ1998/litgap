'use strict';

/**
 * LitGap M1 · 单元测试（Test 角色独立编写）
 *
 * 覆盖：句子切分与字符偏移、证据线索识别、锚点校验、缺口聚类与置信度、
 *       选题生成与证据映射、导出辅助函数、PDF 文本后处理辅助函数。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
 *     node --test tests/unit.test.js
 *
 * 运行（PowerShell）：
 *   cd C:\Users\Myqian\mvp
 *   $env:LLM_BASE_URL=""; $env:LLM_API_KEY=""; $env:LLM_MODEL=""; $env:MVP_PASSWORD="demo"
 *   node --test tests/unit.test.js
 *
 * 说明：本文件只读取 src/ 的实现，不修改实现，不依赖网络与外部服务。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const textTools = require('../src/text');
const evidenceTools = require('../src/evidence');
const gapTools = require('../src/gaps');
const topicTools = require('../src/topics');
const exportTools = require('../src/export');
const pdfTools = require('../src/pdf');

function makePaper(id, rawText) {
  const built = textTools.buildSinglePage(rawText);
  return {
    id,
    name: `${id}.txt`,
    type: 'txt',
    text: built.text,
    pages: built.pages,
    pageCount: built.pageCount
  };
}

test('U-01 文本规范化 / 哈希 / 文件名与截断', () => {
  assert.equal(textTools.normalizeNewlines('a\r\nb\rc\u000bd'), 'a\nb\nc\nd');
  assert.equal(
    textTools.sanitizeText('  a\t\t b  \n\n\n\n c \u0000 '),
    'a b\n\n\nc'
  );
  assert.equal(
    textTools.sha256('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(textTools.titleFromName('dir/paper_01.PDF'), 'paper 01');
  assert.equal(textTools.truncate('abcdef', 3), 'abc…');
  assert.equal(textTools.truncate('abc', 3), 'abc');
});

test('U-02 分页文本构建：字符偏移与页边界', () => {
  const built = textTools.buildPagesFromTexts([
    { number: 1, text: 'Hello world. Second?' },
    { number: 2, text: 'Page two.' }
  ]);
  assert.equal(built.text, 'Hello world. Second?\n\nPage two.');
  assert.equal(built.pageCount, 2);
  assert.equal(built.pages[0].start, 0);
  assert.equal(built.pages[0].end, 'Hello world. Second?'.length);
  assert.equal(built.pages[1].start, built.pages[0].end + 2);
  assert.equal(
    built.text.slice(built.pages[1].start, built.pages[1].end),
    'Page two.'
  );

  const single = textTools.buildSinglePage('  one page  ');
  assert.equal(single.pageCount, 1);
  assert.equal(single.text, 'one page');
  assert.equal(single.pages[0].start, 0);
  assert.equal(single.pages[0].end, 'one page'.length);
});

test('U-03 段落切分：偏移可回指原文', () => {
  const pageText = 'First line.\n\n  Second para.  \n\t\nThird.';
  const absoluteStart = 50;
  const paragraphs = textTools.makeParagraphs(pageText, absoluteStart, 7);

  assert.equal(paragraphs.length, 3);
  assert.deepEqual(paragraphs.map((item) => item.text), [
    'First line.',
    'Second para.',
    'Third.'
  ]);
  assert.deepEqual(paragraphs.map((item) => item.page), [7, 7, 7]);
  assert.deepEqual(paragraphs.map((item) => item.index), [0, 1, 2]);
  for (const paragraph of paragraphs) {
    assert.equal(
      pageText.slice(paragraph.start - absoluteStart, paragraph.end - absoluteStart),
      paragraph.text
    );
  }
});

test('U-04 句子切分：终止符、缩写、小数点、中文标点与字符偏移', () => {
  const base = 'X'.repeat(100);
  const text = 'First sentence. Second sentence! Third one?';
  const sentences = textTools.splitSentences(text, 100, 3, 0);
  assert.equal(sentences.length, 3);
  assert.deepEqual(sentences.map((item) => item.text), [
    'First sentence.',
    'Second sentence!',
    'Third one?'
  ]);
  for (const sentence of sentences) {
    assert.equal((base + text).slice(sentence.start, sentence.end), sentence.text);
    assert.equal(sentence.page, 3);
    assert.equal(sentence.paragraph, 0);
    assert.equal(sentence.terminated, true);
  }

  const decimal = textTools.splitSentences('Value is 3.14 and stable.', 0, 1, 0);
  assert.equal(decimal.length, 1);
  assert.equal(decimal[0].text, 'Value is 3.14 and stable.');

  const abbreviation = textTools.splitSentences(
    'Use e.g. this tool. Another sentence.',
    0,
    1,
    0
  );
  assert.equal(abbreviation.length, 2);
  assert.equal(abbreviation[0].text, 'Use e.g. this tool.');

  const cjk = textTools.splitSentences('这是一句话。这是第二句！这是第三句？', 0, 1, 0);
  assert.equal(cjk.length, 3);
  assert.equal(cjk[2].text, '这是第三句？');

  const heading = textTools.splitSentences('Results', 0, 1, 0);
  assert.equal(heading.length, 1);
  assert.equal(heading[0].terminated, false);

  const quoted = textTools.splitSentences('He said "stop." Then left.', 0, 1, 0);
  assert.equal(quoted.length, 2);
  assert.equal(quoted[0].text, 'He said "stop."');
});

test('U-05 文献句子遍历：页码、段落索引与空输入', () => {
  const paper = makePaper(
    'p1',
    'Intro text without cue.\n\nSecond paragraph. Future work should test this further.\n\nThird.'
  );
  const segments = textTools.sentenceSegments(paper);
  assert.ok(segments.length >= 4);
  for (const segment of segments) {
    assert.equal(paper.text.slice(segment.start, segment.end), segment.text);
    assert.equal(segment.page, 1);
  }
  const paragraphIndexes = new Set(segments.map((segment) => segment.paragraph));
  assert.ok(paragraphIndexes.size >= 2);

  assert.deepEqual(textTools.sentenceSegments(null), []);
  assert.deepEqual(textTools.sentenceSegments({}), []);
});

test('U-06 关键词、Jaccard、top 关键词与偏移取页', () => {
  const tokens = textTools.tokenizeKeywords(
    'Evaluation evaluations deploying deployed; the and only'
  );
  assert.ok(tokens.has('evaluation'));
  assert.ok(tokens.has('deployment'));
  assert.ok(!tokens.has('the'));
  assert.ok(!tokens.has('only'));

  assert.equal(textTools.stemToken('studies'), 'study');
  assert.equal(textTools.stemToken('evaluations'), 'evaluation');
  assert.equal(textTools.stemToken('deployments'), 'deployment');

  assert.equal(
    textTools.jaccard(new Set(['a', 'b']), new Set(['b', 'c'])),
    1 / 3
  );
  assert.equal(textTools.jaccard(new Set(), new Set(['a'])), 0);

  const top = textTools.topKeywords(
    [new Set(['alpha', 'beta']), new Set(['alpha', 'gamma'])],
    2
  );
  assert.deepEqual(top, ['alpha', 'beta']);

  const built = textTools.buildPagesFromTexts([
    { number: 1, text: 'AAAA' },
    { number: 2, text: 'BBBB' }
  ]);
  assert.equal(textTools.pageAtOffset(built.pages, 0), 1);
  assert.equal(textTools.pageAtOffset(built.pages, 3), 1);
  assert.equal(textTools.pageAtOffset(built.pages, built.pages[1].start), 2);
  assert.equal(textTools.pageAtOffset(built.pages, 9999), 2);
  assert.equal(textTools.pageAtOffset([], 5), 1);
});

test('U-07 锚点校验：anchored 与 anchor_failed', () => {
  const paper = { text: 'abcdef' };
  assert.equal(evidenceTools.validateAnchor(paper, 1, 4, 'bcd'), 'anchored');
  assert.equal(evidenceTools.validateAnchor(paper, 1, 4, 'bce'), 'anchor_failed');
  assert.equal(evidenceTools.validateAnchor(paper, -1, 4, 'abcd'), 'anchor_failed');
  assert.equal(evidenceTools.validateAnchor(paper, 1.5, 4, 'bcd'), 'anchor_failed');
  assert.equal(evidenceTools.validateAnchor(paper, 4, 4, ''), 'anchor_failed');
  assert.equal(evidenceTools.validateAnchor(null, 0, 1, 'a'), 'anchor_failed');
});

test('U-08 证据线索识别：四类线索、优先级与中英文', () => {
  const future = evidenceTools.classifySentence(
    'Future work should extend this to other languages.'
  );
  assert.equal(future.kind, 'future_work');
  assert.ok(future.cue.length > 0);

  const limitation = evidenceTools.classifySentence(
    'A key limitation is the small sample.'
  );
  assert.equal(limitation.kind, 'limitation');

  const contrast = evidenceTools.classifySentence(
    'However, our results conflict with prior work.'
  );
  assert.equal(contrast.kind, 'contrast');

  const claim = evidenceTools.classifySentence(
    'We show that citation drift increases.'
  );
  assert.equal(claim.kind, 'claim');

  assert.equal(
    evidenceTools.classifySentence('未来工作应关注部署评估。').kind,
    'future_work'
  );
  assert.equal(
    evidenceTools.classifySentence('然而结果存在矛盾。').kind,
    'contrast'
  );
  assert.equal(
    evidenceTools.classifySentence('The dataset contains 480 questions.'),
    null
  );
});

test('U-09 文献证据抽取：跳过短标题、保留偏移与原句、锚点与哈希', () => {
  const paper = makePaper(
    'p1',
    [
      'Limitations and future work',
      '',
      'We show that citation drift increases as context grows. However, prior studies report stable correspondence.',
      '',
      'Future work should test longitudinal deployment in real-world settings.'
    ].join('\n')
  );

  const evidence = evidenceTools.extractPaperEvidence(paper);
  assert.equal(evidence.length, 3);
  assert.ok(!evidence.some((item) => item.quote === 'Limitations and future work'));

  const kinds = new Set(evidence.map((item) => item.kind));
  assert.ok(kinds.has('claim'));
  assert.ok(kinds.has('contrast'));
  assert.ok(kinds.has('future_work'));

  for (const item of evidence) {
    assert.equal(paper.text.slice(item.start, item.end), item.quote);
    assert.equal(item.anchorStatus, 'anchored');
    assert.equal(item.page, 1);
    assert.equal(
      item.quoteHash,
      crypto.createHash('sha256').update(item.quote, 'utf8').digest('hex')
    );
  }
  assert.deepEqual(
    evidence.map((item) => item.id),
    ['ev-p1-1', 'ev-p1-2', 'ev-p1-3']
  );
  assert.equal(evidence[0].paragraph, 1);
  assert.equal(evidence[2].paragraph, 2);

  assert.deepEqual(
    evidenceTools.extractPaperEvidence(
      makePaper('p2', 'This is a plain sentence about data.')
    ),
    []
  );

  const summary = evidenceTools.summarizeEvidence([
    { kind: 'limitation', anchorStatus: 'anchored' },
    { kind: 'limitation', anchorStatus: 'anchored' },
    { kind: 'claim', anchorStatus: 'anchor_failed' }
  ]);
  assert.deepEqual(summary, {
    total: 3,
    anchored: 2,
    anchorFailed: 1,
    byKind: { limitation: 2, future_work: 0, contrast: 0, claim: 1 }
  });
});

test('U-10 缺口类型映射：limitation/future_work/contrast/practice', () => {
  assert.equal(
    gapTools.mappedTypeForEvidence({
      kind: 'limitation',
      quote: 'A limitation of the design.'
    }),
    'method'
  );
  assert.equal(
    gapTools.mappedTypeForEvidence({
      kind: 'future_work',
      quote: 'Future work is needed.'
    }),
    'knowledge'
  );
  assert.equal(
    gapTools.mappedTypeForEvidence({ kind: 'contrast', quote: 'The findings conflict.' }),
    'evidence'
  );
  assert.equal(
    gapTools.mappedTypeForEvidence({
      kind: 'limitation',
      quote: 'Tested in a real-world deployment.'
    }),
    'practice'
  );
  assert.equal(
    gapTools.mappedTypeForEvidence({ kind: 'claim', quote: 'We show results.' }),
    null
  );
});

test('U-11 置信度规则：高 / 中 / 低与理由字段', () => {
  assert.equal(gapTools.confidenceFor(2, 2).level, '高');
  assert.equal(gapTools.confidenceFor(5, 2).level, '高');
  assert.equal(gapTools.confidenceFor(2, 1).level, '中');
  assert.equal(gapTools.confidenceFor(1, 1).level, '低');
  assert.equal(gapTools.confidenceFor(3, 0).level, '低');
  for (const [count, papers] of [[2, 2], [2, 1], [1, 1]]) {
    const result = gapTools.confidenceFor(count, papers);
    assert.equal(typeof result.reason, 'string');
    assert.ok(result.reason.length > 0);
  }
});

test('U-12 缺口聚类：相似关键词聚合、阈值影响、异类分簇', () => {
  const seeds = [
    {
      id: 's1',
      paperId: 'p1',
      kind: 'limitation',
      quote: 'Our evaluation is limited by a single benchmark and one retrieval model.',
      anchorStatus: 'anchored'
    },
    {
      id: 's2',
      paperId: 'p2',
      kind: 'limitation',
      quote: 'The evaluation uses a single benchmark protocol and one retrieval model.',
      anchorStatus: 'anchored'
    },
    {
      id: 's3',
      paperId: 'p3',
      kind: 'limitation',
      quote: 'Clinical workflow deployment costs were not measured in this pilot.',
      anchorStatus: 'anchored'
    }
  ];

  const clusters = gapTools.clusterTypeSeeds(seeds, 0.18);
  assert.equal(clusters.length, 2);
  assert.deepEqual(
    clusters.map((cluster) => cluster.evidence.length).sort((a, b) => a - b),
    [1, 2]
  );

  const strict = gapTools.clusterTypeSeeds(seeds.slice(0, 2), 0.99);
  assert.equal(strict.length, 2);
  assert.ok(strict.every((cluster) => cluster.evidence.length === 1));
});

test('U-13 缺口生成：种子过滤、证据绑定、置信度与阈值', () => {
  const evidence = [
    {
      id: 'ev1',
      paperId: 'p1',
      kind: 'limitation',
      anchorStatus: 'anchored',
      quote: 'Our evaluation is limited by a single benchmark and one retrieval model.',
      start: 10,
      page: 1
    },
    {
      id: 'ev2',
      paperId: 'p2',
      kind: 'limitation',
      anchorStatus: 'anchored',
      quote: 'The evaluation uses a single benchmark protocol and one retrieval model.',
      start: 20,
      page: 1
    },
    {
      id: 'ev3',
      paperId: 'p1',
      kind: 'future_work',
      anchorStatus: 'anchored',
      quote: 'Future work should test multilingual evidence synthesis.',
      start: 30,
      page: 1
    },
    {
      id: 'ev4',
      paperId: 'p2',
      kind: 'contrast',
      anchorStatus: 'anchored',
      quote: 'Results conflict with prior citation verification studies.',
      start: 40,
      page: 1
    },
    {
      id: 'ev5',
      paperId: 'p3',
      kind: 'limitation',
      anchorStatus: 'anchor_failed',
      quote: 'A failed anchor sentence with a limitation.',
      start: 50,
      page: 1
    },
    {
      id: 'ev6',
      paperId: 'p1',
      kind: 'claim',
      anchorStatus: 'anchored',
      quote: 'We show that citation drift increases.',
      start: 60,
      page: 1
    }
  ];

  const gaps = gapTools.buildGaps(evidence);
  assert.equal(gaps.length, 3);

  const methodGaps = gaps.filter((gap) => gap.type === 'method');
  assert.equal(methodGaps.length, 1);
  assert.deepEqual(methodGaps[0].evidenceIds.slice().sort(), ['ev1', 'ev2']);
  assert.equal(methodGaps[0].confidence, '高');
  assert.equal(methodGaps[0].paperCount, 2);
  assert.equal(methodGaps[0].evidenceCount, 2);
  assert.ok(methodGaps[0].rationale.includes('ev1'));
  assert.ok(methodGaps[0].rationale.includes('anchored'));

  assert.ok(!gaps.some((gap) => gap.evidenceIds.includes('ev5')));
  assert.ok(!gaps.some((gap) => gap.evidenceIds.includes('ev6')));
  for (const gap of gaps) {
    assert.match(gap.id, /^gap-\d{3}$/);
    assert.ok(['高', '中', '低'].includes(gap.confidence));
    assert.equal(gap.evidenceIds.length, gap.evidenceCount);
    assert.equal(gap.paperIds.length, gap.paperCount);
    assert.equal(gap.anchorFailedCount, 0);
    assert.ok(Array.isArray(gap.clusterKeywords));
    assert.ok(typeof gap.confidenceReason === 'string' && gap.confidenceReason.length > 0);
  }
  assert.equal(gaps[0].confidence, '高');

  const loose = gapTools.buildGaps(evidence.slice(0, 2), { jaccardThreshold: 0.99 });
  assert.equal(loose.filter((gap) => gap.type === 'method').length, 2);
  assert.deepEqual(gapTools.buildGaps([]), []);
  assert.deepEqual(gapTools.buildGaps([evidence[4], evidence[5]]), []);
});

test('U-14 选题生成：缺口关联、证据映射、事实/建议标注与数量上限', () => {
  const evidence = [
    {
      id: 'ev1',
      paperId: 'p1',
      kind: 'limitation',
      anchorStatus: 'anchored',
      quote: 'Our evaluation is limited by a single benchmark and one retrieval model.',
      page: 1,
      start: 10,
      end: 80
    },
    {
      id: 'ev2',
      paperId: 'p2',
      kind: 'limitation',
      anchorStatus: 'anchored',
      quote: 'The evaluation uses a single benchmark protocol and one retrieval model.',
      page: 2,
      start: 100,
      end: 170
    },
    {
      id: 'ev3',
      paperId: 'p1',
      kind: 'future_work',
      anchorStatus: 'anchored',
      quote: 'Future work should test multilingual evidence synthesis.',
      page: 3,
      start: 200,
      end: 250
    }
  ];
  const papers = [
    { id: 'p1', name: 'Paper One' },
    { id: 'p2', name: 'Paper Two' }
  ];
  const gaps = gapTools.buildGaps(evidence);
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const topics = topicTools.buildTopics(gaps, evidence, papers);

  assert.ok(topics.length > 0);
  const highGap = gaps.find((gap) => gap.confidence === '高');
  assert.ok(highGap);
  const forHighGap = topics.filter((topic) => topic.gapIds[0] === highGap.id);
  assert.equal(forHighGap.length, 2);
  assert.deepEqual(
    forHighGap.map((topic) => topic.variant).sort(),
    ['primary', 'verification']
  );

  for (const topic of topics) {
    assert.match(topic.id, /^topic-\d{3}$/);
    assert.equal(topic.gapIds.length, 1);
    const gap = gaps.find((item) => item.id === topic.gapIds[0]);
    assert.ok(gap);
    assert.deepEqual(topic.evidenceIds, gap.evidenceIds);
    assert.ok(topic.keyRefs.length >= 1);
    assert.ok(topic.keyRefs.every((paperId) => gap.paperIds.includes(paperId)));

    const facts = topic.factVsSuggestion.literatureFacts;
    assert.equal(facts.length, topic.evidenceIds.length);
    for (const fact of facts) {
      assert.equal(fact.label, '文献事实');
      const source = evidenceById.get(fact.evidenceId);
      assert.ok(source);
      assert.equal(fact.quote, source.quote);
      assert.equal(fact.paperId, source.paperId);
    }
    assert.deepEqual(topic.factVsSuggestion.researchSuggestions, [
      'title',
      'rq',
      'innovation',
      'design',
      'feasibility'
    ]);
    assert.equal(topic.factVsSuggestion.fieldLabels.title, '研究建议');
    assert.equal(topic.factVsSuggestion.fieldLabels.keyRefs, '文献事实');
    assert.ok(topic.factVsSuggestion.disclaimer.length > 0);
  }

  const capped = topicTools.buildTopics(gaps, evidence, papers, {
    maxTopicsPerGap: 1
  });
  assert.ok(capped.length > 0);
  assert.ok(capped.every((topic) => topic.variant === 'primary'));

  assert.equal(
    topicTools.buildTopics(
      [{
        id: 'gap-x',
        type: 'method',
        confidence: '高',
        evidenceIds: [],
        clusterKeywords: [],
        paperCount: 0,
        evidenceCount: 0
      }],
      [],
      []
    ).length,
    0
  );
  assert.equal(
    topicTools.buildTopics(
      [{
        id: 'gap-y',
        type: 'method',
        confidence: '低',
        evidenceIds: ['missing-evidence'],
        clusterKeywords: [],
        paperCount: 0,
        evidenceCount: 0
      }],
      [],
      []
    ).length,
    0
  );
});

test('U-15 导出辅助：耗时格式、安全文件名', () => {
  assert.equal(exportTools.formatDuration(999), '999 ms');
  assert.equal(exportTools.formatDuration(1500), '1.5 秒');
  assert.equal(exportTools.formatDuration(65000), '1 分 5 秒');
  assert.equal(exportTools.formatDuration(Number.NaN), '未记录');
  assert.equal(exportTools.safeFilename('a/b c?'), 'abc');
  assert.ok(exportTools.safeFilename('').length >= 8);
});

test('U-16 PDF 文本后处理辅助：标题识别、页眉页脚、行重组', () => {
  assert.equal(pdfTools.isLikelyHeadingLine('Limitations and future work'), true);
  assert.equal(pdfTools.isLikelyHeadingLine('References'), true);
  assert.equal(
    pdfTools.isLikelyHeadingLine('We report a new method for citation auditing.'),
    false
  );

  const cleaned = pdfTools.cleanPageLines(
    ['12', 'Abstract', 'We find citation drift.', 'Page 2'],
    new Set()
  );
  assert.equal(cleaned, 'We find citation drift.');

  const repeated = pdfTools.repeatedMarginKeys([
    ['Journal of Tests 2024', 'Alpha', 'Body one.', '1'],
    ['Journal of Tests 2025', 'Beta', 'Body two.', '2'],
    ['Journal of Tests 2026', 'Gamma', 'Body three.', '3']
  ]);
  assert.ok(repeated.has('journal of tests #'));

  const lines = pdfTools.extractLinesFromTextContent({
    items: [
      { str: 'Hello', transform: [1, 0, 0, 10, 0, 100], width: 20, hasEOL: false },
      { str: 'world', transform: [1, 0, 0, 10, 25, 100], width: 20, hasEOL: true },
      { str: 'Second line', transform: [1, 0, 0, 10, 0, 80], width: 60, hasEOL: false }
    ]
  });
  assert.deepEqual(lines, ['Hello world', 'Second line']);
});
