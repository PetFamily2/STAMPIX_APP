import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { assertPreservedDependencies } from './lib/release-dependency-policy.mjs';

// Freeze at the verified stage-2 RC that already includes intentional
// scanner/referral/H3 contract updates while preserving Native camera sources.
const base = 'a619fb32d33de5e575f60774159c6637520a7af2';
execFileSync('git', ['merge-base', '--is-ancestor', base, 'HEAD']);
const files = new Set(
  [
    ...execFileSync('git', ['diff', '--name-only', base], { encoding: 'utf8' })
      .trim()
      .split('\n'),
    ...execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n'),
  ].filter(Boolean)
);
// Preserve the camera, billing and RTL contracts; only allow exact reviewed retirements.
for (const file of [
  'components/QrScanner.tsx',
  'app/(authenticated)/(staff)/scanner.tsx',
  'convex/scanner.ts',
  'convex/referrals.ts',
  'app.json',
  'config/appConfig.ts',
  'lib/subscription/billingGuards.ts',
]) {
  const before = execFileSync('git', ['show', `${base}:${file}`]);
  const current = readFileSync(file);
  const approvedAdaptiveWinback =
    file === 'convex/scanner.ts' &&
    createHash('sha256')
      .update(current.toString('utf8').replace(/\r\n/g, '\n'))
      .digest('hex') ===
      '3a25cfd9d337d7d9f2e4486150c4c663697437c89230d1affb9cabf7f10ea835';
  const approvedStoreClientRemoval =
    file === 'config/appConfig.ts' &&
    createHash('sha256')
      .update(current.toString('utf8').replace(/\r\n/g, '\n'))
      .digest('hex') ===
      '6cb2a4b2b8acac48044a20b05bd7f009d730fc0210fb7eb8b592d0ca2542b6dd';
  const approvedWebOnlyAppConfig =
    file === 'app.json' &&
    createHash('sha256')
      .update(current.toString('utf8').replace(/\r\n/g, '\n'))
      .digest('hex') ===
      '8d778e9259d818664f1b54de769d0aad636fe4013b555e8fc3c5f6bee96cb62b';
  const reviewedActiveAdminGuard =
    file === 'convex/referrals.ts' &&
    createHash('sha256')
      .update(current.toString('utf8').replace(/\r\n/g, '\n'))
      .digest('hex') ===
      '839574f828e94f3a40353e96858900933368837676919dbae0103924e6e54389';
  if (
    !before.equals(current) &&
    !approvedAdaptiveWinback &&
    !approvedStoreClientRemoval &&
    !approvedWebOnlyAppConfig &&
    !reviewedActiveAdminGuard
  ) {
    throw new Error(`Protected camera/billing/backend source changed: ${file}`);
  }
}
// Keep the frozen location logic. The retired native map and Expo push
// provider must remain absent; browser map and Web Push are independent.
for (const file of ['hooks/useCurrentLocation.ts']) {
  const approved = execFileSync('git', [
    'show',
    'c8c59939b2c6fb253290251d370c4b1dfa67b8da:' + file,
  ]);
  if (!approved.equals(readFileSync(file)))
    throw new Error('Protected location logic changed: ' + file);
}
if (
  readFileSync('components/customer/DiscoveryMap.tsx', 'utf8') !==
    "export { DiscoveryMap } from './DiscoveryMap.web';\n" ||
  execFileSync('git', ['ls-files', 'contexts/PushNotificationsContext.tsx'], {
    encoding: 'utf8',
  }).trim()
) {
  throw new Error('Retired native map and push paths must not return');
}
// Preserve existing table fields and indexes. The 2026-10-28 full Web launch
// adds exactly two public-discovery read indexes; no field or data migration.
function tableSources(source) {
  const ast = ts.createSourceFile(
    'schema.ts',
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const tables = new Map();
  function walk(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(ast) === 'defineSchema'
    ) {
      const object = node.arguments[0];
      if (!ts.isObjectLiteralExpression(object))
        throw new Error('Unknown schema shape');
      for (const property of object.properties) {
        if (
          ts.isSpreadAssignment(property) &&
          property.expression.getText(ast) === 'authTables'
        ) {
          tables.set('...authTables', property.getText(ast));
          continue;
        }
        if (!ts.isPropertyAssignment(property))
          throw new Error('Unknown table shape');
        tables.set(
          property.name.getText(ast),
          property.initializer.getText(ast)
        );
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(ast);
  if (!tables.size) throw new Error('Missing schema tables');
  return tables;
}
const oldTables = tableSources(
  execFileSync('git', ['show', `${base}:convex/schema.ts`], {
    encoding: 'utf8',
  })
);
const newTables = tableSources(readFileSync('convex/schema.ts', 'utf8'));
function withoutApprovedDiscoveryIndexes(source) {
  const ast = ts.createSourceFile(
    'table.ts',
    `const table = ${source};`,
    ts.ScriptTarget.Latest,
    true
  );
  let node = ast.statements[0].declarationList.declarations[0].initializer;
  const literalIs = (value, expected) =>
    !!value && ts.isStringLiteral(value) && value.text === expected;
  const arrayIs = (value, expected) =>
    !!value &&
    ts.isArrayLiteralExpression(value) &&
    value.elements.length === 1 &&
    literalIs(value.elements[0], expected);
  while (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
  ) {
    const method = node.expression.name.text;
    const [name, options] = node.arguments;
    const placeIndex =
      method === 'index' &&
      node.arguments.length === 2 &&
      literalIs(name, 'by_placeId') &&
      arrayIs(options, 'placeId');
    const searchProperties =
      options && ts.isObjectLiteralExpression(options)
        ? options.properties
        : [];
    const nameIndex =
      method === 'searchIndex' &&
      node.arguments.length === 2 &&
      literalIs(name, 'search_public_name') &&
      searchProperties.length === 2 &&
      searchProperties.every(
        (property) =>
          ts.isPropertyAssignment(property) &&
          ((property.name.getText(ast) === 'searchField' &&
            literalIs(property.initializer, 'name')) ||
            (property.name.getText(ast) === 'filterFields' &&
              arrayIs(property.initializer, 'isActive')))
      );
    if (!placeIndex && !nameIndex) break;
    node = node.expression.expression;
  }
  return node.getText(ast);
}
for (const [name, source] of oldTables) {
  const next = newTables.get(name);
  const unchanged =
    next === source ||
    (name === 'businesses' &&
      withoutApprovedDiscoveryIndexes(next) === source) ||
    (name === 'campaigns' &&
      next
        ?.replace(
          '    adaptiveWinback: v.optional(v.object({\n      fingerprint: v.string(),\n      limit: v.number(),\n      unitCostAgorot: v.number(),\n      budgetAgorot: v.number(),\n      productName: v.optional(v.string()),\n      issued: v.number(),\n      enabled: v.boolean(),\n    })),\n',
          ''
        )
        .replace(
          "    .index('by_businessId_automationEnabled', ['businessId', 'automationEnabled'])\n",
          ''
        )
        .replace(
          "    .index('by_businessId_activationStatus', ['businessId', 'activationStatus'])\n",
          ''
        )
        .replace(
          "    .index('by_businessId_deliveryAttempt', ['businessId', 'managementDelivery.nextAttemptAt'])\n",
          ''
        ) === source) ||
    (name === 'campaignRuns' &&
      next?.replace(
        "    managementMeasurement: v.optional(v.object({\n      state: v.union(v.literal('pending'), v.literal('complete'), v.literal('unavailable')),\n      page: v.number(),\n      cursor: v.optional(v.string()),\n      contacted: v.number(),\n      returned: v.number(),\n      redemptions: v.number(),\n    })),\n",
        ''
      ) === source) ||
    (name === 'staffInvites' &&
      next?.replace(
        "    linkInvite: v.optional(v.boolean()),\n    linkRequestedUserId: v.optional(v.id('users')),\n",
        ''
      ) === source) ||
    (name === 'legalAcceptances' &&
      next?.replace("      v.literal('existing_oauth_explicit'),\n", '') ===
        source);
  if (!next || !unchanged) {
    throw new Error(`Existing schema table changed: ${name}`);
  }
}
const priorPackage = JSON.parse(
  execFileSync('git', ['show', `${base}:package.json`], { encoding: 'utf8' })
);
const nextPackage = JSON.parse(readFileSync('package.json', 'utf8'));
assertPreservedDependencies(
  priorPackage.dependencies,
  nextPackage.dependencies
);
const backend = readFileSync('convex/webScanner.ts', 'utf8');
if (
  /\b(mutation|action|internalMutation|internalAction)\s*\(|ctx\.db\.(patch|insert|delete|replace)|ctx\.scheduler|\.collect\s*\(/.test(
    backend
  )
) {
  throw new Error('Only additive bounded read-only queries are approved');
}
if (
  !backend.includes('requireActorHasBusinessCapability') ||
  !backend.includes('returns:')
) {
  throw new Error('Query auth/validators missing');
}
for (const file of files) {
  if (
    !/^(lib\/web-scanner|components\/web-scanner|web\/scanner-business)\//.test(
      file
    )
  ) {
    continue;
  }
  const source = readFileSync(file, 'utf8');
  // Reviewed camera-device preference only, never QR/receipt/customer or write intents.
  // Keep every other scanner module under the existing no-localStorage boundary.
  const cameraPreferenceOnly =
    file === 'lib/web-scanner/savedCamera.ts' &&
    createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex') ===
      '398dd28b52ea6398ce50ce02fdcd4989f88d4b05f29c1255913e05dc00eceefb';
  if (
    /useMutation|console\.|AsyncStorage|localStorage|CacheStorage|indexedDB|analytics|errorReporting|navigator\.serviceWorker|\.sync\.register|WebSocket/.test(
      (cameraPreferenceOnly
        ? source.replaceAll('localStorage', 'cameraPreference')
        : source
      ).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    )
  ) {
    throw new Error(`Disallowed business scanner dependency: ${file}`);
  }
}
const workflow = readFileSync('.github/workflows/branch-verify.yml', 'utf8');
if (
  !workflow.includes('shared-web:') ||
  !workflow.includes('needs: verify') ||
  !workflow.includes("needs.verify.result == 'success'") ||
  !workflow.includes('cancel-in-progress: true') ||
  !workflow.includes('EXPECTED_HEAD:') ||
  workflow.includes('phase3c1-preview-e2e.mjs') ||
  workflow.includes('product-preview.mjs') ||
  workflow.includes('seed synthetic') ||
  /^\s+(push|schedule|workflow_dispatch):/m.test(workflow)
)
  throw new Error(
    'Verified exact-head shared backend workflow required; no fixtures'
  );
const audit = readFileSync('scripts/phase3c1-dev-audit.mjs', 'utf8');
if (
  audit.includes('--sync') ||
  audit.includes('dryRun: false') ||
  !audit.includes('assertAuditRpc(path, body')
) {
  throw new Error('Audit must have no activation path and guard every RPC');
}
// biome-ignore lint/suspicious/noConsole: safe verification summary only.
console.log(
  'Phase 3 boundaries pass: Native camera/billing/RTL and existing business mutations unchanged; existing shared backend selected only after exact-head verification; no fixtures.'
);

const seedTemplate = readFileSync(
  'scripts/phase3-preview/fixtures.ts.template',
  'utf8'
);
if (
  seedTemplate.includes('export const seed = mutation(') ||
  !seedTemplate.includes('internalMutation') ||
  !seedTemplate.includes('PHASE3_FIXTURE_SECRET') ||
  !seedTemplate.includes('CONVEX_CLOUD_URL') ||
  execFileSync('git', ['ls-files', 'convex/*phase3Fixtures*'], {
    encoding: 'utf8',
  }).trim()
) {
  throw new Error(
    'Synthetic seed must exist only in isolated Preview staging, never regular backend'
  );
}
