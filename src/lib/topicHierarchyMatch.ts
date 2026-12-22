import type { ManifestData, ShardManifest } from '@/types/question';

const TOPIC_CODE_ALIASES: Record<string, string[]> = {
  BB_03: ['Immunology and Physiology', 'Immunology & Physiology'],
  CH_02: ['Proteins and Enzymes', 'Proteins & Enzymes'],
  CH_03: ['Acid-Base, Blood Gases, and Electrolytes', 'Acid-Base, Blood Gases & Electrolytes'],
  HE_01: ['Hematology Physiology', 'Physiology'],
  HE_02: ['Hematology Disease States', 'Disease States'],
  HE_03: ['Hematology Laboratory Testing', 'Laboratory Testing'],
  MI_03: ['Analytic Procedures for Mycobacteriology', 'Mycobacteriology and Nocardia'],
  MI_04: ['Analytic Procedures for Virology', 'Virology'],
  MI_05: ['Analytic Procedures for Parasitology', 'Parasitology'],
  MI_06: ['Analytic Procedures for Mycology', 'Mycology'],
  MI_07: ['Postanalytic Procedures & Laboratory Operations', 'Postanalytic Procedures', 'Serology'],
};

export function normalizeTopicLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^analytic procedures for\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getMatchingLevel2Keys(manifest: ManifestData, shard: ShardManifest): string[] {
  const discTree = manifest.disciplines[shard.disciplineCode]?.level2Topics;
  if (!discTree) return [];
  const allKeys = Object.keys(discTree);

  // Single-shard disciplines (e.g., UA, BF, LO) span all level-2 categories under their discipline.
  const discTopicCodes = new Set(
    manifest.shards
      .filter((s) => s.disciplineCode === shard.disciplineCode)
      .map((s) => s.topicCode),
  );
  if (discTopicCodes.size <= 1) {
    return allKeys;
  }

  if (discTree[shard.topicName]) {
    return [shard.topicName];
  }

  const candidateNames = [shard.topicName, ...(TOPIC_CODE_ALIASES[shard.topicCode] ?? [])];
  const candidateNorms = new Set(candidateNames.map(normalizeTopicLabel));
  const matched = allKeys.filter((key) => {
    const keyNorm = normalizeTopicLabel(key);
    if (candidateNorms.has(keyNorm)) return true;
    const rawKeyLower = key.toLowerCase().replace(/&/g, 'and');
    return candidateNames.some((c) => rawKeyLower === c.toLowerCase().replace(/&/g, 'and'));
  });
  return matched;
}

export function doesAscpPathMatchShard(
  manifest: ManifestData,
  shard: ShardManifest,
  ascpPath: string,
): boolean {
  if (
    ascpPath === shard.disciplineName ||
    ascpPath === `${shard.disciplineName} > ${shard.topicName}` ||
    ascpPath.startsWith(`${shard.disciplineName} > ${shard.topicName} > `)
  ) {
    return true;
  }
  const parts = ascpPath.split(' > ');
  if (parts.length < 2) return false;
  if (normalizeTopicLabel(parts[0]) !== normalizeTopicLabel(shard.disciplineName)) {
    return false;
  }
  const level2 = parts[1];
  const level2Norm = normalizeTopicLabel(level2);
  const matchingKeys = getMatchingLevel2Keys(manifest, shard);
  return matchingKeys.some((k) => normalizeTopicLabel(k) === level2Norm);
}
