/**
 * Normaliza texto para comparacao case-insensitive e sem acentos extras.
 */
function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function includesAny(haystack, needles) {
  if (!needles || needles.length === 0) return true;
  const text = normalize(haystack);
  return needles.some((needle) => text.includes(normalize(needle)));
}

/**
 * Verifica se um e-mail casa com uma regra (assunto e/ou destinatario/remetente).
 * @param {object} email
 * @param {object} rule
 * @returns {boolean}
 */
export function matchesRule(email, rule) {
  const match = rule.match || {};
  const subjectOk = includesAny(email.subject, match.subjectContains);
  const fromOk = includesAny(email.from, match.fromContains);
  const toOk = includesAny(
    [email.to, email.cc].filter(Boolean).join(' '),
    match.toContains
  );

  const hasSubjectConstraint = Array.isArray(match.subjectContains) && match.subjectContains.length > 0;
  const hasFromConstraint = Array.isArray(match.fromContains) && match.fromContains.length > 0;
  const hasToConstraint = Array.isArray(match.toContains) && match.toContains.length > 0;

  if (!hasSubjectConstraint && !hasFromConstraint && !hasToConstraint) {
    return false;
  }

  return subjectOk && fromOk && toOk;
}

/**
 * Retorna a primeira regra que casa com o e-mail, ou null.
 */
export function findMatchingRule(email, rules) {
  for (const rule of rules) {
    if (matchesRule(email, rule)) return rule;
  }
  return null;
}

/**
 * Filtra e-mails que casam com alguma regra e anexa a regra encontrada.
 */
export function matchEmails(emails, rules) {
  const results = [];

  for (const email of emails) {
    const rule = findMatchingRule(email, rules);
    if (rule) {
      results.push({ email, rule });
    }
  }

  return results;
}
