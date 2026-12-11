// @ts-check
// The project manifests by file name (a .NET project file goes by its extension instead): the files project-map.js
// gives the cartographer (manifestsOf) and the dependency files refactor-cadence.js does not count as a clash
// between two dependency findings (#161). Its own module, with no require, so both read it without a cycle.

'use strict';

const MANIFESTS = ['build.gradle', 'build.gradle.kts', 'Cargo.toml', 'go.mod', 'package.json', 'pom.xml', 'pyproject.toml'];

module.exports = {
  MANIFESTS,
};
