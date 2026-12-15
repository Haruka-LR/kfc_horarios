export type NameSearchCandidate = {
  id: string;
  fullName: string;
  role?: string | null;
};

export type NameSearchResult<T extends NameSearchCandidate> = {
  matches: T[];
  suggestions: T[];
};

function normalizeText(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function levenshteinDistance(first: string, second: string) {
  const previous = Array.from({ length: second.length + 1 }, (_, index) => index);

  for (let firstIndex = 1; firstIndex <= first.length; firstIndex++) {
    const current = [firstIndex];
    for (let secondIndex = 1; secondIndex <= second.length; secondIndex++) {
      current[secondIndex] = Math.min(
        current[secondIndex - 1] + 1,
        previous[secondIndex] + 1,
        previous[secondIndex - 1] +
          (first[firstIndex - 1] === second[secondIndex - 1] ? 0 : 1),
      );
    }
    for (let index = 0; index < current.length; index++) {
      previous[index] = current[index];
    }
  }

  return previous[second.length];
}

function similarity(first: string, second: string) {
  if (!first || !second) return 0;
  const longest = Math.max(first.length, second.length);
  return 1 - levenshteinDistance(first, second) / longest;
}

function scoreCandidate(candidate: NameSearchCandidate, query: string) {
  const normalizedName = normalizeText(candidate.fullName);
  const normalizedRole = normalizeText(candidate.role ?? "");
  const normalizedQuery = normalizeText(query);
  const queryTerms = normalizedQuery.split(" ").filter(Boolean);
  const nameTerms = normalizedName.split(" ").filter(Boolean);

  if (!normalizedQuery) return 0;
  if (normalizedName === normalizedQuery) return 1_000;
  if (normalizedName.replace(/\s+/g, "") === normalizedQuery.replace(/\s+/g, "")) {
    return 950;
  }

  const termsMatchName = queryTerms.every((term) =>
    nameTerms.some((nameTerm) => nameTerm.includes(term)),
  );
  if (termsMatchName) {
    const orderedTerms = queryTerms.every((term) => normalizedName.includes(term));
    return (orderedTerms ? 850 : 720) + queryTerms.length * 10;
  }

  const searchableText = `${normalizedName} ${normalizedRole}`;
  if (queryTerms.every((term) => searchableText.includes(term))) {
    return 620 + queryTerms.length * 10;
  }

  const closestTermScores = queryTerms.map((term) => {
    const nameScore = Math.max(...nameTerms.map((nameTerm) => similarity(term, nameTerm)), 0);
    const roleScore = normalizedRole ? similarity(term, normalizedRole) : 0;
    return Math.max(nameScore, roleScore);
  });
  return (closestTermScores.reduce((total, score) => total + score, 0) / closestTermScores.length) * 100;
}

export function searchNames<T extends NameSearchCandidate>(
  candidates: T[],
  query: string,
): NameSearchResult<T> {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) {
    return {
      matches: [...candidates],
      suggestions: [],
    };
  }

  const ranked = candidates
    .map((candidate) => ({ candidate, score: scoreCandidate(candidate, normalizedQuery) }))
    .filter(({ score }) => score >= 620)
    .sort((first, second) => {
      if (second.score !== first.score) return second.score - first.score;
      return first.candidate.fullName.localeCompare(second.candidate.fullName, "es");
    });

  const suggestions =
    ranked.length === 0
      ? candidates
          .map((candidate) => ({ candidate, score: scoreCandidate(candidate, normalizedQuery) }))
          .filter(({ score }) => score >= 55)
          .sort((first, second) => second.score - first.score)
          .slice(0, 4)
          .map(({ candidate }) => candidate)
      : [];

  return {
    matches: ranked.map(({ candidate }) => candidate),
    suggestions,
  };
}
