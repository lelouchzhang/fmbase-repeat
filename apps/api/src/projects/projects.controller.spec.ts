import { ORG_ROLE_KEY } from '@fmbase/constants';
import { describe, expect, it, vi } from 'vitest';
import { ProjectsController } from './projects.controller.js';
import type { ProjectsService } from './projects.service.js';

describe('ProjectsController service role key endpoint', () => {
  it('requires the admin organization role', () => {
    const role = Reflect.getMetadata(
      ORG_ROLE_KEY,
      ProjectsController.prototype.getServiceRoleApiKey,
    );
    expect(role).toBe('admin');
  });

  it('delegates to the service role key lookup', async () => {
    const projectsService = {
      getServiceRoleApiKey: vi
        .fn()
        .mockResolvedValue({ serviceRoleApiKey: 'service-jwt' }),
    } as unknown as ProjectsService;
    const controller = new ProjectsController(projectsService);

    const result = await controller.getServiceRoleApiKey('acme', 'my-proj');

    expect(projectsService.getServiceRoleApiKey).toHaveBeenCalledWith(
      'acme',
      'my-proj',
    );
    expect(result).toEqual({ serviceRoleApiKey: 'service-jwt' });
  });
});
