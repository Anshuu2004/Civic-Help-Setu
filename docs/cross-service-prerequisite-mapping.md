# Cross-Service Prerequisite Dependency Mapping

## Overview
Issue #1672 models directed acyclic graphs (DAGs) representing sequential prerequisites across civic services (e.g., obtaining an Income Certificate or Land Mutation prior to filing a Housing Scheme claim).

## Functional Capabilities
- **Strict Cycle Prevention**: Rejects any dependency entry that introduces a circular loop between services.
- **Source Linkage**: Every prerequisite edge requires an official portal citation or statutory rule notification and a `lastVerifiedDate`.
- **Topological Plan Sequencing**: Resolves the optimal task completion order and highlights specific blocking prerequisites based on which credentials the citizen already holds.
- **Administrative Access Guard**: Limits dependency authoring to authorized catalog curators.
