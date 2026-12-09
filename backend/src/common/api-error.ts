/**
 * Turns an error that is not an HTTP exception (database, programme) into an
 * answer the user understands: a stable code, the HTTP status and a French
 * explanation. Pure logic, without Nest or Prisma at run time.
 */
export type ApiErrorCode =
  | 'DUPLICATE'
  | 'LINKED_DATA'
  | 'NOT_FOUND'
  | 'VALUE_TOO_LONG'
  | 'INVALID_DATA'
  | 'ACCESS_DENIED'
  | 'DATABASE_BUSY'
  | 'DATABASE_UNAVAILABLE'
  | 'DATABASE_OUTDATED'
  | 'CONFLICT'
  | 'INTERNAL';

export type ApiErrorAnswer = { status: number; code: ApiErrorCode; message: string };

/** French names of the fields that most often collide. */
const FIELD_LABELS: Record<string, string> = {
  name: 'nom', code: 'code', number: 'numéro', email: 'e-mail', username: 'identifiant', phone: 'téléphone',
  employeeNumber: 'matricule', externalId: 'identifiant externe', serviceUnitId: 'unité', userId: 'personne',
  patientId: 'patient', clinicId: 'établissement', departmentId: 'département', roomId: 'salle',
};

const fieldList = (target: unknown) => {
  const fields = Array.isArray(target) ? target.map(String) : typeof target === 'string' ? target.replace(/_key$|_idx$/, '').split('_').slice(1) : [];
  const labels = [...new Set(fields.filter((field) => field !== 'clinicId').map((field) => FIELD_LABELS[field] ?? field))];
  return labels.length ? labels.join(', ') : null;
};

type ErrorLike = { name?: unknown; code?: unknown; message?: unknown; meta?: { target?: unknown; field_name?: unknown; column_name?: unknown } };

export function describeServerError(error: unknown): ApiErrorAnswer {
  const value = (error ?? {}) as ErrorLike;
  const name = String(value.name ?? '');
  const code = typeof value.code === 'string' ? value.code : '';
  const text = String(value.message ?? '');

  // PostgreSQL row-level security: the establishment's data protection refused the operation.
  if (/row-level security|violates row level security/i.test(text) || code === '42501') {
    return { status: 403, code: 'ACCESS_DENIED', message: 'La protection des données de l’établissement a refusé cette opération : elle concerne des données auxquelles votre compte n’a pas accès.' };
  }
  switch (code) {
    case 'P2002': {
      const fields = fieldList(value.meta?.target);
      return { status: 409, code: 'DUPLICATE', message: fields ? `Un élément identique existe déjà (même ${fields}). Modifiez-le ou choisissez une autre valeur.` : 'Un élément identique existe déjà. Modifiez-le ou choisissez une autre valeur.' };
    }
    case 'P2003':
    case 'P2014':
      return { status: 409, code: 'LINKED_DATA', message: 'Cet élément est lié à d’autres données (patients, factures, salles…) : il ne peut pas être supprimé ou rattaché ainsi. Désactivez-le plutôt.' };
    case 'P2025':
    case 'P2015':
    case 'P2018':
      return { status: 404, code: 'NOT_FOUND', message: 'L’élément demandé est introuvable : il a peut-être été supprimé ou modifié entre-temps. Actualisez la page.' };
    case 'P2000':
      return { status: 400, code: 'VALUE_TOO_LONG', message: 'Un des textes saisis est trop long. Raccourcissez-le puis recommencez.' };
    case 'P2006':
    case 'P2007':
    case 'P2011':
    case 'P2012':
    case 'P2013':
      return { status: 400, code: 'INVALID_DATA', message: 'Une information obligatoire manque ou a un format invalide. Vérifiez le formulaire puis recommencez.' };
    case 'P2034':
      return { status: 409, code: 'CONFLICT', message: 'Une autre personne modifiait les mêmes données au même moment. Recommencez dans un instant.' };
    case 'P2024':
      return { status: 503, code: 'DATABASE_BUSY', message: 'La base de données est très occupée en ce moment. Patientez quelques secondes puis recommencez.' };
    case 'P2021':
    case 'P2022':
      return { status: 503, code: 'DATABASE_OUTDATED', message: 'La base de données n’est pas à jour avec cette version d’Aulia Care (mise à jour non appliquée). Prévenez l’administrateur technique.' };
    case 'P1000':
    case 'P1001':
    case 'P1002':
    case 'P1008':
    case 'P1017':
      return { status: 503, code: 'DATABASE_UNAVAILABLE', message: 'La base de données ne répond pas. Le serveur redémarre peut-être : patientez une minute puis recommencez.' };
  }
  if (name === 'PrismaClientInitializationError' || /Can't reach database server|Connection terminated|ECONNREFUSED|ECONNRESET/i.test(text)) {
    return { status: 503, code: 'DATABASE_UNAVAILABLE', message: 'La base de données ne répond pas. Le serveur redémarre peut-être : patientez une minute puis recommencez.' };
  }
  if (name === 'PrismaClientValidationError') {
    return { status: 400, code: 'INVALID_DATA', message: 'Les informations envoyées ne correspondent pas à ce que le serveur attend. Vérifiez le formulaire ; si cela se reproduit, signalez-le.' };
  }
  return { status: 500, code: 'INTERNAL', message: 'Le serveur a rencontré une erreur inattendue. Aucune modification n’a été enregistrée. Si cela se reproduit, signalez-le avec la référence ci-dessous.' };
}
