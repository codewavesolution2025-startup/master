import { Injectable, PipeTransform, BadRequestException } from '@nestjs/common';
import { Matches, ValidationOptions } from 'class-validator';

/**
 * Format UUID accepté par PostgreSQL (8-4-4-4-12 caractères hexadécimaux).
 *
 * `@IsUUID()` de class-validator exige un UUID conforme RFC 4122 (version 1 à 8).
 * Les identifiants saisis à la main dans les données de démonstration
 * (ex. 40000000-0000-0000-0000-000000000012) sont valides pour PostgreSQL
 * mais refusés par `@IsUUID()`, d'où l'erreur « must be a UUID ».
 */
export const UUID_PG_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const IsUuid = (options?: ValidationOptions): PropertyDecorator =>
  Matches(UUID_PG_REGEX, { message: '$property doit être un identifiant valide', ...options });

/** Pipe de paramètre : identifiant au format PostgreSQL (accepte les identifiants de démonstration) */
@Injectable()
export class IdPgPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (!UUID_PG_REGEX.test(value)) throw new BadRequestException('Identifiant invalide');
    return value;
  }
}
