/** Tests for VSCodeResourceProvider: loading, path resolution and containment. */

import { describe, it, expect, beforeEach } from 'vitest';
import { VSCodeResourceProvider } from './VSCodeResourceProvider';
import { createWorkspaceResRoots } from '../resRoots/workspaceResRoots';
import { fireWorkspacePathEvent } from '../resRoots/workspaceResRoots.testkit';
import { MAX_READ_BYTES } from '../readWorkspaceFile';
import { HOST_PATH_CASE } from '../hostPathCase';
import { createMockUriForScheme } from '../vscodeMocks.testkit';
import { createMockUri, createMockFileData, vscode } from '../test-setup';

const FILE = 1;
const SYMBOLIC_LINK = 64;

/**
 * A `stat` that finds a `project.godot` only at `projectFile`, and every other path as a regular file of `size` bytes,
 * so `readFile` alone decides whether a resource exists.
 */
function statWithProjectAt(projectFile: string | null, fileStat = { type: FILE, size: 100 }) {
  return (uri: ReturnType<typeof createMockUri>) => {
    const path = uri.fsPath.replace(/\\/g, '/');
    if (path.endsWith('/project.godot') && path !== projectFile)
      return Promise.reject(new Error('Not found'));
    return Promise.resolve({ ...fileStat, ctime: 0, mtime: 0 });
  };
}

/** The fsPath of every read, in order, with forward slashes. */
function readPaths(): string[] {
  return vscode.workspace.fs.readFile.mock.calls.map(([uri]: [ReturnType<typeof createMockUri>]) =>
    uri.fsPath.replace(/\\/g, '/')
  );
}

describe('VSCodeResourceProvider', () => {
  let provider: VSCodeResourceProvider;
  let roots: ReturnType<typeof createWorkspaceResRoots>;
  let workspaceRoot: ReturnType<typeof createMockUri>;
  let documentUri: ReturnType<typeof createMockUri>;

  beforeEach(() => {
    workspaceRoot = createMockUri('/workspace');
    documentUri = createMockUri('/workspace/scenes/test.tscn');
    vscode.workspace.getWorkspaceFolder.mockReturnValue({ uri: workspaceRoot });
    roots = createWorkspaceResRoots();
    provider = new VSCodeResourceProvider(roots, workspaceRoot, documentUri);

    vscode.workspace.fs.stat.mockImplementation(statWithProjectAt('/workspace/project.godot'));
  });

  describe('Path Resolution', () => {
    it('should resolve res:// path to workspace root', async () => {
      const tscnContent = '[gd_scene format=3]\n[node name="Door" type="Node3D"]';
      const mockData = createMockFileData(tscnContent);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(mockData);

      const result = await provider.loadResource('res://scenes/Door.tscn', 'PackedScene');

      expect(result).toBe(tscnContent);
      expect(vscode.workspace.fs.readFile).toHaveBeenCalled();
    });

    it.each(['clip.ogv', 'atlas.dds', 'sheet.ktx', 'sheet.ktx2', 'sheet.ctex'])(
      'sends only the first maxBytes bytes of %s',
      async (file) => {
        vscode.workspace.fs.readFile.mockResolvedValueOnce(new Uint8Array([1, 2, 3, 4, 5, 6]));

        const result = await provider.loadResource(`res://${file}`, undefined, 4);

        expect(new Uint8Array(result as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3, 4]));
      }
    );

    it('should resolve nested directory paths correctly', async () => {
      const content = 'texture data';
      const mockData = createMockFileData(content);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(mockData);

      const result = await provider.loadResource('res://assets/textures/wood/oak.png', 'Texture2D');

      expect(result).toBeInstanceOf(ArrayBuffer);
      expect(vscode.workspace.fs.readFile).toHaveBeenCalled();
    });

    it("resolves res:// under a loose scene's own directory, as the editor features do", async () => {
      vscode.workspace.fs.stat.mockImplementation(statWithProjectAt(null));
      const looseProvider = new VSCodeResourceProvider(
        roots,
        workspaceRoot,
        createMockUri('/workspace/Scenes/Level1/Level1.tscn')
      );
      vscode.workspace.fs.readFile.mockResolvedValue(createMockFileData('glb-bytes'));

      await looseProvider.loadResource('res://props/chest.glb', 'PackedScene');

      expect(readPaths()).toEqual(['/workspace/Scenes/Level1/props/chest.glb']);
    });

    it("never reads a loose scene's res:// path under the workspace root", async () => {
      vscode.workspace.fs.stat.mockImplementation(statWithProjectAt(null));
      const looseProvider = new VSCodeResourceProvider(
        roots,
        workspaceRoot,
        createMockUri('/workspace/Scenes/Level1/Level1.tscn')
      );
      vscode.workspace.fs.readFile.mockRejectedValue(new Error('Not found'));

      await expect(looseProvider.loadResource('res://props/chest.glb', 'PackedScene')).rejects.toThrow(
        /Failed to load resource/
      );
      expect(readPaths()).toEqual(['/workspace/Scenes/Level1/props/chest.glb']);
    });

    it("never reads a res:// path of a scene inside a project under the scene's own directory", async () => {
      vscode.workspace.fs.readFile.mockRejectedValue(new Error('Not found'));

      await expect(provider.loadResource('res://icon.png', 'Texture2D')).rejects.toThrow(
        /Failed to load resource/
      );
      expect(readPaths()).toEqual(['/workspace/icon.png']);
    });

    it('lists a res:// folder that climbs out of the root as no folder, not as an error', async () => {
      await expect(provider.listDirectory('res://../../../etc')).resolves.toBeNull();
    });

    it('should prevent path traversal attacks', async () => {
      const maliciousPath = 'res://../../../etc/passwd';

      await expect(provider.loadResource(maliciousPath, 'PackedScene')).rejects.toThrow(
        /Path traversal detected/
      );
    });

    it('refuses a sibling directory whose path merely starts with the root spelling', async () => {
      // The boundary is the separator, not the prefix: `/workspace-secrets/...`
      // starts with `/workspace`, so a bare `startsWith` admits every sibling.
      await expect(
        provider.loadResource('res://../../workspace-secrets/key.pem', 'PackedScene')
      ).rejects.toThrow(/Path traversal detected/);
    });

    it('refuses a res:// path that climbs out of the project root, though it stays inside the workspace', async () => {
      // project.godot at /workspace/game: `res://../other.png` escapes it, while
      // /workspace/other.png lies inside the workspace.
      vscode.workspace.fs.stat.mockImplementation(statWithProjectAt('/workspace/game/project.godot'));
      const gameProvider = new VSCodeResourceProvider(
        roots,
        workspaceRoot,
        createMockUri('/workspace/game/scenes/level.tscn')
      );

      await expect(gameProvider.loadResource('res://../other.png', 'Texture2D')).rejects.toThrow(
        /climbs out of the res:\/\/ root/
      );
      expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
    });

    describe('when the workspace is a subfolder of a project', () => {
      let nestedProvider: VSCodeResourceProvider;

      beforeEach(() => {
        const folder = createMockUri('/workspace/scenes');
        vscode.workspace.getWorkspaceFolder.mockReturnValue({ uri: folder });
        nestedProvider = new VSCodeResourceProvider(roots, folder, documentUri);
      });

      it('loads a res:// texture from the project outside the opened folder', async () => {
        const bytes = new Uint8Array([7, 8, 9]);
        vscode.workspace.fs.readFile.mockResolvedValueOnce(bytes);

        const resource = await nestedProvider.loadResource('res://textures/icon.png', 'Texture2D');

        expect(new Uint8Array(resource as ArrayBuffer)).toEqual(bytes);
        expect(readPaths()).toEqual(['/workspace/textures/icon.png']);
        expect(nestedProvider.getServedResPath(createMockUri('/workspace/textures/icon.png'))).toBe(
          'res://textures/icon.png'
        );
      });

      it('rejects a res:// path that climbs out of the project', async () => {
        await expect(nestedProvider.loadResource('res://../other.png')).rejects.toThrow(
          'Path traversal detected: res://../other.png climbs out of the res:// root'
        );
        expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
      });

      it('loads a relative path that climbs from the scene into the project', async () => {
        vscode.workspace.fs.readFile.mockResolvedValueOnce(new Uint8Array([1]));

        await nestedProvider.loadResource('../textures/icon.png', 'Texture2D');

        expect(readPaths()).toEqual(['/workspace/textures/icon.png']);
      });

      it('uses the project as the bound on a climbing relative path', async () => {
        await expect(nestedProvider.loadResource('../../other.png')).rejects.toThrow(
          'Path traversal detected: ../../other.png resolves outside workspace bounds (/workspace)'
        );
        expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
      });
    });

    it('uses URI paths and retains the filesystem identity in a virtual workspace', async () => {
      const remoteUri = (path: string, authority = 'repo') =>
        createMockUriForScheme(path, 'vscode-vfs', authority);
      const folder = remoteUri('/workspace/scenes');
      vscode.workspace.getWorkspaceFolder.mockReturnValue({ uri: folder });
      vscode.workspace.fs.readFile.mockResolvedValueOnce(new Uint8Array([2]));
      const remoteProvider = new VSCodeResourceProvider(
        roots,
        folder,
        remoteUri('/workspace/scenes/test.tscn')
      );

      await remoteProvider.loadResource('../textures/icon.png', 'Texture2D');

      const [readUri] = vscode.workspace.fs.readFile.mock.calls[0];
      expect(readUri.toString()).toBe('vscode-vfs://repo/workspace/textures/icon.png');
      expect(remoteProvider.getServedResPath(remoteUri('/workspace/textures/icon.png'))).toBe(
        '../textures/icon.png'
      );
      expect(remoteProvider.getServedResPath(remoteUri('/workspace/textures/icon.png', 'other'))).toBeNull();
      expect(await remoteProvider.resPathOf(remoteUri('/workspace/textures/icon.png', 'other'))).toBeNull();
    });

    it('gives the workspace error when the document has no root', async () => {
      vscode.workspace.getWorkspaceFolder.mockReturnValue(undefined);

      await expect(provider.loadResource('res://icon.png')).rejects.toThrow(
        'expected /workspace/scenes/test.tscn inside the workspace /workspace'
      );
      expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
    });

    it('should handle paths without res:// prefix', async () => {
      const content = 'shader code';
      const mockData = createMockFileData(content);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(mockData);

      const result = await provider.loadResource('shaders/custom.gdshader', 'Shader');

      expect(typeof result).toBe('string');
      expect(result).toBe(content);
    });

    it("reads a relative path that climbs from the document's directory, as Godot resolves it", async () => {
      // documentUri is /workspace/scenes/test.tscn, so `../textures/wood.png` is
      // /workspace/textures/wood.png: inside the project and the workspace.
      let readUri: ReturnType<typeof createMockUri> | undefined;
      vscode.workspace.fs.readFile.mockImplementation((uri: ReturnType<typeof createMockUri>) => {
        if (uri.fsPath.replace(/\\/g, '/') !== '/workspace/textures/wood.png') {
          return Promise.reject(new Error('Not found'));
        }
        readUri = uri;
        return Promise.resolve(createMockFileData('wood-bytes'));
      });

      await provider.loadResource('../textures/wood.png', 'Texture2D');

      expect(readUri?.fsPath.replace(/\\/g, '/')).toBe('/workspace/textures/wood.png');
    });

    it.runIf(HOST_PATH_CASE === 'sensitive')(
      'refuses a sibling of the workspace whose name differs only in case, on a case-sensitive host',
      async () => {
        const gameProvider = new VSCodeResourceProvider(
          roots,
          createMockUri('/w/Game'),
          createMockUri('/w/Game/scenes/level.tscn')
        );

        await expect(gameProvider.loadResource('../../game/secret.txt', 'TextFile')).rejects.toThrow(
          /Failed to load resource/
        );
        expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
      }
    );

    it('uses the workspace as the relative path bound for a loose scene', async () => {
      vscode.workspace.fs.stat.mockImplementation(statWithProjectAt(null));
      vscode.workspace.fs.readFile.mockResolvedValueOnce(new Uint8Array([1]));

      await provider.loadResource('../textures/icon.png', 'Texture2D');

      expect(readPaths()).toEqual(['/workspace/textures/icon.png']);
      await expect(provider.loadResource('../../other.png', 'Texture2D')).rejects.toThrow(
        'Path traversal detected: ../../other.png resolves outside workspace bounds (/workspace)'
      );
      expect(vscode.workspace.fs.readFile).toHaveBeenCalledTimes(1);
    });

    it('refuses a relative path outside the workspace when there is no root', async () => {
      vscode.workspace.getWorkspaceFolder.mockReturnValue(undefined);

      await expect(provider.loadResource('../../other.png', 'Texture2D')).rejects.toThrow(
        'Path traversal detected: ../../other.png resolves outside workspace bounds (/workspace)'
      );
      expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
    });
  });

  describe('File Loading', () => {
    it('should load text resource as string', async () => {
      const tscnContent = '[gd_scene format=3]\n[node name="Test" type="Node3D"]';
      const mockData = createMockFileData(tscnContent);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(mockData);

      const result = await provider.loadResource('res://test.tscn', 'PackedScene');

      expect(typeof result).toBe('string');
      expect(result).toBe(tscnContent);
    });

    it('should load binary resource as ArrayBuffer', async () => {
      // A PNG header.
      const binaryData = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(binaryData);

      const result = await provider.loadResource('res://icon.png', 'Texture2D');

      expect(result).toBeInstanceOf(ArrayBuffer);
      expect((result as ArrayBuffer).byteLength).toBe(8);

      const resultView = new Uint8Array(result as ArrayBuffer);
      expect(Array.from(resultView)).toEqual(Array.from(binaryData));
    });

    it('should throw error when file does not exist', async () => {
      const notFoundError = new Error('File not found');
      vscode.workspace.fs.readFile.mockRejectedValue(notFoundError);

      await expect(provider.loadResource('res://missing.tscn', 'PackedScene')).rejects.toThrow(
        /Failed to load resource.*missing\.tscn/
      );
    });
  });

  describe('Read Limits', () => {
    it('refuses a resource over the size limit and reads none of it', async () => {
      vscode.workspace.fs.stat.mockImplementation(
        statWithProjectAt('/workspace/project.godot', { type: FILE, size: MAX_READ_BYTES + 1 })
      );

      await expect(provider.loadResource('res://models/huge.glb', 'PackedScene')).rejects.toThrow(
        /Failed to load resource: res:\/\/models\/huge\.glb \(.*over the limit/
      );
      expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
    });

    it('refuses a resource that is a symbolic link and reads nothing through it', async () => {
      vscode.workspace.fs.stat.mockImplementation(
        statWithProjectAt('/workspace/project.godot', { type: FILE | SYMBOLIC_LINK, size: 100 })
      );

      await expect(provider.loadResource('res://textures/a.png', 'Texture2D')).rejects.toThrow(
        /symbolic link/
      );
      expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
    });

    it('reads a resource exactly at the size limit', async () => {
      vscode.workspace.fs.stat.mockImplementation(
        statWithProjectAt('/workspace/project.godot', { type: FILE, size: MAX_READ_BYTES })
      );
      vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('scene'));

      expect(await provider.loadResource('res://big.tscn', 'PackedScene')).toBe('scene');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty files', async () => {
      const emptyData = createMockFileData('');

      vscode.workspace.fs.readFile.mockResolvedValueOnce(emptyData);

      const result = await provider.loadResource('res://empty.tscn', 'PackedScene');

      expect(typeof result).toBe('string');
      expect(result).toBe('');
    });

    it('should handle file read permission errors', async () => {
      const permissionError = new Error('EACCES: permission denied');
      vscode.workspace.fs.readFile.mockRejectedValue(permissionError);

      await expect(provider.loadResource('res://protected.tscn', 'PackedScene')).rejects.toThrow(
        /Failed to load resource.*protected\.tscn/
      );
    });

    it('should handle paths with special characters', async () => {
      const content = 'scene content';
      const mockData = createMockFileData(content);

      vscode.workspace.fs.readFile.mockResolvedValueOnce(mockData);

      // Spaces, hyphens, underscores
      const result = await provider.loadResource('res://my scenes/door-v2_final.tscn', 'PackedScene');

      expect(typeof result).toBe('string');
      expect(result).toBe(content);
    });
  });

  describe('Served Resource Tracking', () => {
    it('returns null for a file that was never loaded through this provider', () => {
      const resPath = provider.getServedResPath(createMockUri('/workspace/textures/wood.png'));

      expect(resPath).toBeNull();
    });

    it('records the exact res:// string served for a resource resolved via the project-root branch', async () => {
      vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('texture data'));

      await provider.loadResource('res://textures/wood.png', 'Texture2D');

      const resPath = provider.getServedResPath(createMockUri('/workspace/textures/wood.png'));
      expect(resPath).toBe('res://textures/wood.png');
    });

    it.runIf(HOST_PATH_CASE === 'insensitive')(
      'matches a served resource in any case of its path',
      async () => {
        vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('texture data'));

        // Requested with mixed case; the watcher later reports the on-disk path lowercased.
        await provider.loadResource('res://Textures/Wood.png', 'Texture2D');

        const resPath = provider.getServedResPath(createMockUri('/workspace/textures/wood.png'));
        // The original served string, not a re-derivation from the lowercase watcher path.
        expect(resPath).toBe('res://Textures/Wood.png');
      }
    );

    it.runIf(HOST_PATH_CASE === 'sensitive')(
      'tells apart two files whose paths differ only in case on a case-sensitive filesystem',
      async () => {
        vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('texture data'));

        await provider.loadResource('res://Textures/Wood.png', 'Texture2D');

        expect(provider.getServedResPath(createMockUri('/workspace/textures/wood.png'))).toBeNull();
      }
    );

    it("records the fsPath under a loose scene's own directory, so it round-trips on later invalidation", async () => {
      vscode.workspace.fs.stat.mockImplementation(statWithProjectAt(null));
      vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('icon-bytes'));

      await provider.loadResource('res://icon.png', 'Texture2D');

      const resPath = provider.getServedResPath(createMockUri('/workspace/scenes/icon.png'));
      expect(resPath).toBe('res://icon.png');
    });

    it('records a resolved candidate even when the read fails, so a later on-disk creation can still be matched', async () => {
      vscode.workspace.fs.readFile.mockRejectedValue(new Error('ENOENT'));

      await expect(provider.loadResource('res://textures/missing.png', 'Texture2D')).rejects.toThrow();

      const resPath = provider.getServedResPath(createMockUri('/workspace/textures/missing.png'));
      expect(resPath).toBe('res://textures/missing.png');
    });

    it('matches a served resource looked up with Windows-style backslash separators', async () => {
      vscode.workspace.fs.readFile.mockResolvedValueOnce(createMockFileData('texture data'));

      await provider.loadResource('res://textures/wood.png', 'Texture2D');

      // The watcher (or a caller building a raw OS path) may report the same
      // file with backslash separators instead of the forward slashes the
      // provider's own Uri.joinPath resolution produced internally.
      const resPath = provider.getServedResPath(createMockUri('/workspace\\textures\\wood.png'));
      expect(resPath).toBe('res://textures/wood.png');
    });
  });

  describe('getServedResPaths', () => {
    it('lists each res:// path once, though it was served twice', async () => {
      vscode.workspace.fs.readFile.mockResolvedValue(createMockFileData('texture data'));
      await provider.loadResource('res://textures/wood.png', 'Texture2D');
      await provider.loadResource('res://icon.png', 'Texture2D');
      await provider.loadResource('res://icon.png', 'Texture2D');

      expect(provider.getServedResPaths().sort()).toEqual(['res://icon.png', 'res://textures/wood.png']);
    });

    it('lists a path whose read failed, since its file can still appear', async () => {
      vscode.workspace.fs.readFile.mockRejectedValue(new Error('ENOENT'));

      await expect(provider.loadResource('res://textures/missing.png', 'Texture2D')).rejects.toThrow();

      expect(provider.getServedResPaths()).toEqual(['res://textures/missing.png']);
    });

    it('lists nothing before the first load', () => {
      expect(provider.getServedResPaths()).toEqual([]);
    });
  });

  describe('hasResRootMoved', () => {
    function projectFilesIn(...dirs: string[]): void {
      vscode.workspace.fs.stat.mockImplementation((uri: ReturnType<typeof createMockUri>) => {
        const isProjectFile = uri.fsPath.endsWith('/project.godot');
        return !isProjectFile || dirs.some((dir) => uri.fsPath === `${dir}/project.godot`)
          ? Promise.resolve({ type: 1, ctime: 0, mtime: 0, size: 100 })
          : Promise.reject(new Error('Not found'));
      });
    }

    async function serveOneResource(): Promise<void> {
      vscode.workspace.fs.readFile.mockResolvedValue(createMockFileData('texture data'));
      await provider.loadResource('res://textures/wood.png', 'Texture2D');
    }

    it('is true once a project.godot appears nearer the document than the cached root', async () => {
      await serveOneResource();
      projectFilesIn('/workspace', '/workspace/scenes');
      fireWorkspacePathEvent('onDidCreate', '/workspace/scenes/project.godot');

      expect(await provider.hasResRootMoved()).toBe(true);
    });

    it('is true once the cached root loses its project.godot', async () => {
      const nestedDocument = createMockUri('/workspace/game/scenes/test.tscn');
      provider = new VSCodeResourceProvider(roots, workspaceRoot, nestedDocument);
      projectFilesIn('/workspace/game');
      await serveOneResource();
      projectFilesIn();
      fireWorkspacePathEvent('onDidDelete', '/workspace/game/project.godot');

      expect(await provider.hasResRootMoved()).toBe(true);
    });

    it('is true for a loose scene once a project.godot appears above it', async () => {
      projectFilesIn();
      await serveOneResource();
      projectFilesIn('/workspace');
      fireWorkspacePathEvent('onDidCreate', '/workspace/project.godot');

      expect(await provider.hasResRootMoved()).toBe(true);
    });

    it('is false while the cached root still holds the nearest project.godot', async () => {
      await serveOneResource();
      projectFilesIn('/workspace', '/workspace/other');
      fireWorkspacePathEvent('onDidCreate', '/workspace/other/project.godot');

      expect(await provider.hasResRootMoved()).toBe(false);
    });

    it('is false before any load resolved a root, and walks nothing', async () => {
      vscode.workspace.fs.stat.mockClear();

      expect(await provider.hasResRootMoved()).toBe(false);
      expect(vscode.workspace.fs.stat).not.toHaveBeenCalled();
    });
  });
});
