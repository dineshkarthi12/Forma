// Metro config for a pnpm (hoisted) monorepo.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules"), path.resolve(workspaceRoot, "node_modules")];

// React is pinned to 19.0.0 workspace-wide (pnpm-workspace.yaml overrides), so no aliasing is needed.
module.exports = config;
