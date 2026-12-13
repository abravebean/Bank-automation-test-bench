// Jenkins pipeline: the same continuous integration flow as .github/workflows/playwright.yml.
//
//   Install -> Lint -> API tests (+ Cucumber BDD, Postman) -> E2E tests -> Publish report
//
// Agent requirements: Linux, Node.js 20 on the PATH, and Docker (for a throwaway PostgreSQL 16,
// like the service container in GitHub Actions). `playwright install --with-deps` needs root or
// passwordless sudo for the OS packages; on an agent that already has them, drop `--with-deps`.
//
// Plugins used: Pipeline, JUnit, HTML Publisher (publishHTML). Optional credentials for the
// real-bank UI run (Secret text): bank-url, bank-username, bank-password.
pipeline {
    agent any

    parameters {
        booleanParam(
            name: 'USE_BANK_CREDENTIALS',
            defaultValue: false,
            description: 'Run the E2E login tests against BANK_URL from the bank-url / bank-username / bank-password credentials. Off: they run against the built-in Ledgerline demo bank.'
        )
    }

    options {
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
        disableConcurrentBuilds()
    }

    environment {
        CI = 'true'
        HEADLESS = 'true'
        // Each test stage writes its own blob file (named by CI_JOB_ID); keep earlier ones so
        // the Publish stage can merge them, like the compliance job in GitHub Actions.
        PWTEST_BLOB_DO_NOT_REMOVE = '1'
        PG_CONTAINER = "testbench-pg-${env.BUILD_TAG}"
    }

    stages {
        stage('Install') {
            steps {
                sh 'node --version && npm --version'
                sh 'rm -rf blob-report all-blob-reports reports/junit'
                sh 'npm ci'
                sh 'npx playwright install --with-deps'
            }
        }

        stage('Lint') {
            steps {
                // Strict TypeScript type-check of the whole suite (same step as GitHub Actions).
                sh 'npm run lint'
            }
        }

        stage('Start PostgreSQL') {
            steps {
                sh '''
                    docker run -d --rm --name "$PG_CONTAINER" \
                      -e POSTGRES_USER=testbench -e POSTGRES_PASSWORD=testbench -e POSTGRES_DB=testbench \
                      -p 127.0.0.1::5432 postgres:16
                    for i in $(seq 1 30); do
                      docker exec "$PG_CONTAINER" pg_isready -U testbench && exit 0
                      sleep 2
                    done
                    echo "PostgreSQL did not become ready" >&2
                    exit 1
                '''
                script {
                    // A random host port, so parallel builds on one agent never collide.
                    def port = sh(script: 'docker port "$PG_CONTAINER" 5432/tcp | head -1 | sed "s/.*://"', returnStdout: true).trim()
                    env.DATABASE_URL = "postgres://testbench:testbench@127.0.0.1:${port}/testbench"
                }
            }
        }

        stage('API tests') {
            environment {
                CI_JOB_ID = 'api'
                PLAYWRIGHT_HTML_OUTPUT_DIR = 'playwright-report-api'
            }
            steps {
                sh 'npx bddgen'
                sh 'npx playwright test --project=unit --project=api --project=a11y --project=dashboard --project=bdd-recorder --project=bank --project=bdd-bank --project=security'
            }
            post {
                always {
                    sh 'mkdir -p reports/junit && cp test-results/junit.xml reports/junit/api.xml || true'
                }
            }
        }

        stage('Cucumber BDD') {
            environment {
                CI_JOB_ID = 'cucumber'
                PLAYWRIGHT_HTML_OUTPUT_DIR = 'playwright-report-cucumber'
            }
            steps {
                sh 'npm run test:cucumber'
            }
            post {
                always {
                    sh 'mkdir -p reports/junit && cp test-results/junit.xml reports/junit/cucumber.xml || true'
                }
            }
        }

        stage('Postman (Newman)') {
            steps {
                sh 'npm run test:postman'
            }
        }

        stage('E2E tests') {
            environment {
                CI_JOB_ID = 'e2e'
                PLAYWRIGHT_HTML_OUTPUT_DIR = 'playwright-report-e2e'
            }
            steps {
                script {
                    def e2e = 'npx playwright test --project=chromium --project=firefox --project=webkit --project=bdd-login'
                    if (params.USE_BANK_CREDENTIALS) {
                        withCredentials([
                            string(credentialsId: 'bank-url', variable: 'BANK_URL'),
                            string(credentialsId: 'bank-username', variable: 'BANK_USERNAME'),
                            string(credentialsId: 'bank-password', variable: 'BANK_PASSWORD'),
                        ]) {
                            sh e2e
                        }
                    } else {
                        sh e2e
                    }
                }
            }
            post {
                always {
                    sh 'mkdir -p reports/junit && cp test-results/junit.xml reports/junit/e2e.xml || true'
                }
            }
        }
    }

    post {
        always {
            // Publish report: merge every stage's raw results into one HTML report and one
            // compliance evidence report, even when tests failed (that is what the report records).
            sh 'docker rm -f "$PG_CONTAINER" || true'
            sh '''
                if ls blob-report/*.zip >/dev/null 2>&1; then
                  npx playwright merge-reports --config merge.config.ts ./blob-report
                fi
            '''
            junit allowEmptyResults: true, testResults: 'reports/junit/*.xml'
            publishHTML(target: [
                reportName: 'Playwright report',
                reportDir: 'playwright-report',
                reportFiles: 'index.html',
                allowMissing: true,
                alwaysLinkToLastBuild: true,
                keepAll: true,
            ])
            publishHTML(target: [
                reportName: 'Compliance report',
                reportDir: 'compliance-report',
                reportFiles: 'index.html',
                allowMissing: true,
                alwaysLinkToLastBuild: true,
                keepAll: true,
            ])
            archiveArtifacts allowEmptyArchive: true, artifacts: 'compliance-report/**, reports/newman/**, playwright-report-*/**'
        }
    }
}
