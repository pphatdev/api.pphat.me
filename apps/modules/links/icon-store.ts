/**
 * Uploaded link icons are committed to a public GitHub repo through the Contents API
 * and served from raw.githubusercontent.com (which sends nosniff + a sandbox CSP).
 *
 * Paths are content-addressed (`link-icons/<sha256>.<ext>`): no user or link id is
 * published, identical images are stored once, and a URL never changes meaning.
 * Old files are never deleted by the API.
 */

const GITHUB_API = "https://api.github.com";
const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,100}$/;

export const ICON_EXTENSIONS: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/gif": "gif",
	"image/webp": "webp",
	"image/x-icon": "ico",
};

export interface IconStoreConfig {
	/** "owner/repo" */
	repo: string;
	branch: string;
	token: string;
}

export interface IconStore {
	/** Commit the image (if not already there) and return its public URL. */
	put(bytes: Uint8Array, mime: string): Promise<string>;
}

export class IconStoreError extends Error { }

/** Config from env, or null when uploads aren't set up (no token or repo). */
export function iconStoreConfig(env: Env): IconStoreConfig | null {
	const repo = env.GITHUB_ASSETS_REPO?.trim() ?? "";
	const branch = env.GITHUB_ASSETS_BRANCH?.trim() || "main";
	const token = env.GITHUB_ASSETS_TOKEN?.trim() ?? "";
	if (!REPO_RE.test(repo) || !BRANCH_RE.test(branch) || !token) return null;
	return { repo, branch, token };
}

export function githubIconStore(config: IconStoreConfig, fetcher: typeof fetch = fetch): IconStore {
	return {
		async put(bytes, mime) {
			const ext = ICON_EXTENSIONS[mime];
			if (!ext) throw new IconStoreError(`Unsupported icon type ${mime}`);
			const path = `link-icons/${await sha256Hex(bytes)}.${ext}`;

			const url = `${GITHUB_API}/repos/${config.repo}/contents/${path}`;
			const headers = {
				Authorization: `Bearer ${config.token}`,
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
				"User-Agent": "api.pphat.me",
			};
			const res = await fetcher(url, {
				method: "PUT",
				headers: { ...headers, "Content-Type": "application/json" },
				body: JSON.stringify({ message: `chore(link-icons): add ${path}`, content: toBase64(bytes), branch: config.branch }),
			});
			if (!res.ok) {
				// 422 is also "path already exists". Content-addressed, so an existing file is this image.
				const exists =
					res.status === 422 &&
					(await fetcher(`${url}?ref=${encodeURIComponent(config.branch)}`, { method: "GET", headers })).ok;
				if (!exists) throw new IconStoreError(`GitHub upload failed (${res.status})`);
			}
			return `https://raw.githubusercontent.com/${config.repo}/${config.branch}/${path}`;
		},
	};
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}
