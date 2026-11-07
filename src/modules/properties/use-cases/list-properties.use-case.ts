import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  ILike,
  Repository,
  type FindOptionsOrder,
  type FindOptionsWhere,
} from 'typeorm';
import type {
  ListPropertiesQueryDto,
  PropertySortField,
} from '../dto/list-properties-query.dto';
import { Property } from '../entities/property.entity';

export type PropertyPage = {
  properties: Property[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

const SORT_COLUMNS: Record<PropertySortField, keyof Property> = {
  addedDate: 'createdAt',
  monthlyRent: 'monthlyRent',
};

/** Neutralise les jokers LIKE saisis par l'utilisateur (`%`, `_`, `\`). */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}

@Injectable()
export class ListPropertiesUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  async execute(
    ownerId: string,
    query: ListPropertiesQueryDto,
  ): Promise<PropertyPage> {
    const { page, limit, search, status, sortBy, sortOrder } = query;

    const base: FindOptionsWhere<Property> =
      status === 'all' ? { ownerId } : { ownerId, status };

    const where: FindOptionsWhere<Property>[] = search
      ? [
          { ...base, name: ILike(`%${escapeLikePattern(search)}%`) },
          { ...base, address: ILike(`%${escapeLikePattern(search)}%`) },
        ]
      : [base];

    const direction = sortOrder === 'asc' ? 'ASC' : 'DESC';
    // L'id départage les égalités : sans lui, la pagination peut dupliquer
    // ou sauter des lignes d'une page à l'autre.
    const order = {
      [SORT_COLUMNS[sortBy]]: direction,
      id: 'ASC',
    } as FindOptionsOrder<Property>;

    const [properties, total] = await this.properties.findAndCount({
      where,
      order,
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      properties,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
