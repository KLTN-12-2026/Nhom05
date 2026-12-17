package com.example.demochatbot.live;

import com.example.demochatbot.model.*;
import com.example.demochatbot.service.evaluate.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AppCoverageMysqlTests {
    private DriverManagerDataSource source(String name) {
        int port = Integer.parseInt(System.getenv().getOrDefault("HALM_TEST_MYSQL_PORT", "3306"));
        return new DriverManagerDataSource("jdbc:mysql://127.0.0.1:" + port + "/" + name,
            System.getenv("DB_USERNAME"), System.getenv("DB_PASSWORD"));
    }
    @Test void concurrentDevicesRetryExpiryAndLegacyFields() throws Exception {
        String schema = "halm_coverage_test_" + UUID.randomUUID().toString().replace("-","");
        var admin = new JdbcTemplate(source(""));
        admin.execute("CREATE DATABASE " + schema);
        try {
            var ds = source(schema); var jdbc = new JdbcTemplate(ds);
            var migration = Files.readString(Path.of("../Database/migrations/20261209_app_reading_coverage.sql"))
                .lines().filter(line -> !line.startsWith("--")).reduce("", (a,b) -> a + "\n" + b);
            jdbc.execute(migration); jdbc.execute(migration);
            jdbc.execute("CREATE TABLE access_record(access_record_id INT PRIMARY KEY,customer_id VARCHAR(255), book_id VARCHAR(50),status VARCHAR(20),end_date DATETIME,current_page INT,reading_percentage DOUBLE) ENGINE=InnoDB");
            jdbc.update("INSERT INTO access_record VALUES(1,'C','B','ACTIVE',NULL,3,12.5)");
            var catalog = mock(CoverageCatalog.class);
            Book book = new Book(); book.setBook_id("B");
            Customer user = new Customer(); user.setCustomer_id("C");
            when(catalog.forBook(book)).thenReturn(new CoverageCatalog.Basis("v1",10000));
            var service = new AppCoverageService(jdbc,catalog);
            new org.springframework.jdbc.datasource.init.ResourceDatabasePopulator(
                new org.springframework.core.io.ClassPathResource("reading-progress-schema.sql")).execute(ds);
            var contents=mock(BookContentStore.class);
            when(contents.version(book)).thenReturn("v1");
            when(contents.isEpub(book)).thenReturn(true);
            var shared=new ReadingProgressService(jdbc,contents,service);
            var tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
            assertFalse(tx.execute(s -> shared.saveWeb(user,book,"v1",1,49.99)).canEvaluate());
            assertThrows(ResponseStatusException.class, () -> shared.requireReview(user,book));
            assertFalse(service.eligibility(user,book).canEvaluate());
            var start = new CountDownLatch(1);
            try (var pool = Executors.newFixedThreadPool(3)) {
                List<Future<?>> futures = new ArrayList<>();
                for (var pair : List.<List<Object>>of(List.of(0,3000),List.of(0,3000),List.of(2500,5000))) {
                    futures.add(pool.submit(() -> {
                        start.await();
                        return tx.execute(state -> service.sync(user,book,new AppCoverageService.Batch("v1",1,List.of(pair))));
                    }));
                }
                start.countDown();
                for (var future : futures) future.get(15, TimeUnit.SECONDS);
            }
            assertEquals(5000,service.eligibility(user,book).confirmed());
            assertEquals(50.0,shared.status(user,book).readingPercentage());
            assertTrue(shared.status(user,book).canEvaluate());
            shared.requireReview(user,book);
            assertEquals(60.0,tx.execute(s -> shared.saveWeb(user,book,"v1",4,60.0)).readingPercentage());
            assertEquals(60.0,tx.execute(s -> shared.saveWeb(user,book,"v1",1,10.0)).readingPercentage());
            Customer other=new Customer(); other.setCustomer_id("OTHER");
            assertEquals(0.0,shared.status(other,book).readingPercentage());
            var all = new AppCoverageService.Batch("v1",1,List.of(List.of(0,10000)));
            for (int i=0;i<2;i++) assertEquals(10000,tx.execute(s -> service.sync(user,book,all)).confirmed());
            assertEquals(3,jdbc.queryForObject("SELECT current_page FROM access_record",Integer.class));
            assertEquals(12.5,jdbc.queryForObject("SELECT reading_percentage FROM access_record",Double.class));
            jdbc.update("UPDATE access_record SET end_date=CURRENT_TIMESTAMP - INTERVAL 1 SECOND");
            assertThrows(ResponseStatusException.class, () -> tx.execute(s -> service.sync(user,book,all)));
            assertTrue(service.eligibility(user,book).canEvaluate());
            Customer unknown = new Customer(); unknown.setCustomer_id("autre");
            assertThrows(ResponseStatusException.class, () -> tx.execute(s -> service.sync(unknown,book,all)));
            when(catalog.forBook(book)).thenReturn(new CoverageCatalog.Basis("v2",10000));
            when(contents.version(book)).thenReturn("v2");
            assertEquals(0,service.eligibility(user,book).confirmed());
            assertEquals(0.0,shared.status(user,book).readingPercentage());
            assertFalse(shared.status(user,book).canEvaluate());
            assertThrows(ResponseStatusException.class, () -> tx.execute(s -> shared.saveWeb(user,book,"v1",9,100.0)));
            jdbc.execute("RENAME TABLE app_reading_coverage TO app_reading_coverage_20261209_backup");
            assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM app_reading_coverage_20261209_backup",Integer.class));
        } finally { admin.execute("DROP DATABASE " + schema); }
    }
}
