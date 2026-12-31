import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleService } from '../db/drizzle.service.js';
import { buildProjectUrl, ProjectsService } from './projects.service.js';

const NOW = new Date('2026-12-26T00:00:00.000Z');

function rowWithLegacyProjectUrl(slug: string) {
  return {
    id: 'project-1',
    organizationId: 'org-1',
    name: 'Demo',
    slug,
    databaseSchema: 'proj_abcd1234',
    projectUrl: `http://localhost:3000/organizations/acme/projects/${slug}`,
    anonymousApiKey: 'anon-jwt',
    serviceRoleApiKey: 'service-jwt',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function createConfig() {
  return {
    get: vi.fn((key: string) =>
      key === 'API_URL' ? 'http://localhost:3000' : undefined,
    ),
  } as unknown as ConfigService;
}

describe('buildProjectUrl', () => {
  it('appends /api when API_URL has no path prefix', () => {
    expect(buildProjectUrl('http://localhost:3000', 'my-proj')).toBe(
      'http://localhost:3000/api/projects/my-proj',
    );
  });

  it('does not duplicate /api or trailing slashes', () => {
    expect(buildProjectUrl('http://localhost:3000/api/', 'my-proj')).toBe(
      'http://localhost:3000/api/projects/my-proj',
    );
  });
});

describe('ProjectsService projectUrl', () => {
  it('recomputes projectUrl from slug on detail reads (fixes legacy rows)', async () => {
    const db = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [rowWithLegacyProjectUrl('my-proj')],
              }),
            }),
          }),
        }),
      }),
    };
    const service = new ProjectsService(
      createConfig(),
      {} as JwtService,
      { db } as unknown as DrizzleService,
    );

    const project = await service.getProjectsBySlug('acme', 'my-proj', 'user-1');
    expect(project.projectUrl).toBe(
      'http://localhost:3000/api/projects/my-proj',
    );
    expect(project.anonymousApiKey).toBe('anon-jwt');
    expect(project).not.toHaveProperty('serviceRoleApiKey');
  });

  it('recomputes projectUrl on list reads too', async () => {
    const db = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: async () => [rowWithLegacyProjectUrl('legacy-proj')],
            }),
          }),
        }),
      }),
    };
    const service = new ProjectsService(
      createConfig(),
      {} as JwtService,
      { db } as unknown as DrizzleService,
    );

    const [item] = await service.getProjectsInorganization('acme', 'user-1');
    expect(item.projectUrl).toBe(
      'http://localhost:3000/api/projects/legacy-proj',
    );
  });

  it('stores the REST project base URL on create', async () => {
    const insertedValues: Record<string, unknown>[] = [];
    const createdRow = rowWithLegacyProjectUrl('demo-placeholder');
    const tx = {
      execute: vi.fn().mockResolvedValue(undefined),
      insert: () => ({
        values: (values: Record<string, unknown>) => {
          insertedValues.push(values);
          return {
            returning: async () => [
              { ...createdRow, ...values, id: 'project-1' },
            ],
          };
        },
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [
              { ...createdRow, ...insertedValues[0], ...patch },
            ],
          }),
        }),
      }),
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: 'org-1', slug: 'acme' }],
          }),
        }),
      }),
      transaction: async (run: (txArg: typeof tx) => Promise<unknown>) =>
        run(tx),
    };
    const jwtService = {
      sign: vi.fn().mockReturnValue('signed-jwt'),
    } as unknown as JwtService;

    const service = new ProjectsService(
      createConfig(),
      jwtService,
      { db } as unknown as DrizzleService,
    );
    const project = await service.createProject('acme', { name: 'Demo' });

    expect(project.projectUrl).toBe(
      `http://localhost:3000/api/projects/${project.slug}`,
    );
    expect(insertedValues[0].projectUrl).toBe(project.projectUrl);
  });
});

describe('ProjectsService.getServiceRoleApiKey', () => {
  function createDb(rows: unknown[]) {
    return {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => rows,
            }),
          }),
        }),
      }),
    };
  }

  it('returns only the service role key for an existing project', async () => {
    const service = new ProjectsService(
      createConfig(),
      {} as JwtService,
      {
        db: createDb([{ serviceRoleApiKey: 'service-jwt' }]),
      } as unknown as DrizzleService,
    );

    const result = await service.getServiceRoleApiKey('acme', 'my-proj');
    expect(result).toEqual({ serviceRoleApiKey: 'service-jwt' });
  });

  it('throws NotFoundException when the project does not exist', async () => {
    const service = new ProjectsService(
      createConfig(),
      {} as JwtService,
      { db: createDb([]) } as unknown as DrizzleService,
    );

    await expect(
      service.getServiceRoleApiKey('acme', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
