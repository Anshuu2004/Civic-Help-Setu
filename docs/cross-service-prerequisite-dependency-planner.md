# Cross-Service Prerequisite Dependency Planner (#1691)

## Problem & Context
Citizens in India often struggle with multi-tier government paperwork. For example, acquiring a higher education scholarship often demands an OBC-NCL certificate, which in turn demands a Domicile Certificate and parental Income Certificate, each requiring distinct base utility bills or birth documents. Citizens often visit offices out of order, leading to rejected counter visits.

## Solution Architecture
1. **Topological Prerequisite DAG**: Represents services and documents as a directed acyclic graph.
2. **Dynamic Unlocking**: Evaluates documents currently possessed by the citizen and calculates immediate "actionable now" steps.
3. **Turnaround Estimation**: Sums estimated processing days across critical path nodes so citizens can budget adequate lead time.
4. **Source & Authority Attribution**: Every prerequisite node carries official issuing authority details and authoritative online portal links (e.g., e-District, ServicePlus).

## Verification
Automated test suite is located in `src/services/crossServicePrerequisiteDependencyPlannerService.test.js`, testing topological sorting, possessed-document acceleration, and error handling for invalid entities.
