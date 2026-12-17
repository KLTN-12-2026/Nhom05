package com.example.demochatbot.live;

import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.evaluate.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.*;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "spring.jpa.hibernate.ddl-auto=validate", "spring.rabbitmq.listener.simple.auto-startup=false",
    "halm.support.confirmation-email.enabled=false"
})
class SharedReadingHttpTests {
    @LocalServerPort int port;
    @Autowired AccountRepository accounts;
    @Autowired CustomerRepository customers;
    @Autowired BookRepository books;
    @Autowired AccessRecordRepository access;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcTemplate jdbc;
    final HttpClient client=HttpClient.newHttpClient();
    String token;

    HttpResponse<String> request(String method,String path,String body) throws Exception {
        var builder=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path))
            .timeout(Duration.ofSeconds(20)).header("Authorization","Bearer "+token)
            .header("Content-Type","application/json");
        return client.send(builder.method(method,body==null ? HttpRequest.BodyPublishers.noBody() :
            HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());
    }
    void copyEpub(String id,Path file) throws Exception {
        try(var input=new ClassPathResource("catalog-books/"+id+".epub").getInputStream()) {
            Files.copy(input,file,StandardCopyOption.REPLACE_EXISTING);
        }
    }

    @Test void appAndWebShareEligibilityAndRejectOldFilesAndRevokedAccess() throws Exception {
        String suffix=UUID.randomUUID().toString().substring(0,8), id="IT-"+suffix, userId="IT-"+suffix;
        Path directory=Path.of("uploads","pdfs"); Files.createDirectories(directory);
        Path file=Files.createTempFile(directory,"shared-reading-", ".epub");
        Account account=new Account(); account.setUsername("reading-test-"+suffix);
        account.setPassword("unused-test-password"); account.setRole(Role.USER); account.setStatus("ACTIVE");
        try {
            accounts.saveAndFlush(account);
            Customer user=new Customer(); user.setCustomer_id(userId); user.setCustomerName("Reading fixture");
            user.setEmail(suffix+"@example.invalid"); user.setAccount(account); customers.saveAndFlush(user);
            copyEpub("PS005",file);
            Book book=new Book(); book.setBook_id(id); book.setBookName("Reading fixture"); book.setAuthor("Test");
            book.setImg_url("/fixture"); book.setRent_price(0.0); book.setTotalPages(100); book.setFileFormat("EPUB");
            book.setPdfPublicId("local:pdfs/"+file.getFileName()); book.setPdf_url("/uploads/pdfs/"+file.getFileName()); books.saveAndFlush(book);
            Access_Record loan=new Access_Record(); loan.setCustomer(user); loan.setBook(book); loan.setStatus("ACTIVE");
            loan.setStart_date(LocalDateTime.now()); loan.setEnd_date(LocalDateTime.now().plusDays(1)); access.saveAndFlush(loan);
            token=tokens.generateToken(account.getUsername(),"USER");
            var descriptor=new CoverageCatalog().describe(book); assertNotNull(descriptor);
            String version=descriptor.basis().version(), web="/api/home/books/"+id, app="/api/app/books/"+id;
            var metadata=request("GET",web+"/read-url",null);
            assertEquals(200,metadata.statusCode()); assertTrue(metadata.body().contains(version));
            var download=client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+web+"/content"))
                .header("Authorization","Bearer "+token).GET().build(),HttpResponse.BodyHandlers.ofByteArray());
            assertEquals(200,download.statusCode()); assertArrayEquals(Files.readAllBytes(file),download.body());
            String webProgress="{\"currentPage\":4999,\"readingPercentage\":100,\"totalPages\":10000,\"contentVersion\":\""+version+"\"}";
            assertEquals(200,request("POST",web+"/reading-progress",webProgress).statusCode());
            assertTrue(request("GET",app+"/coverage",null).body().contains("\"canEvaluate\":false"));
            String review="{\"star\":4,\"content\":\"Integration fixture\"}";
            assertEquals(403,request("POST",web+"/evaluates",review).statusCode());
            assertEquals(403,request("POST",app+"/evaluates",review).statusCode());
            int half=(descriptor.basis().total()+1)/2;
            String batch="{\"contentVersion\":\""+version+"\",\"offsetVersion\":1,\"spans\":[[0,"+half+"]]}";
            assertEquals(200,request("POST",app+"/coverage",batch).statusCode());
            assertTrue(request("GET",web+"/evaluate-eligibility",null).body().contains("\"canEvaluate\":true"));
            var shelf=request("GET","/api/home/bookshelf",null);
            assertEquals(200,shelf.statusCode());
            var percent=java.util.regex.Pattern.compile("\"readingPercentage\":([0-9.]+)").matcher(shelf.body());
            assertTrue(percent.find()); assertTrue(Double.parseDouble(percent.group(1))>=50);
            assertEquals(201,request("POST",web+"/evaluates",review).statusCode());
            assertEquals(201,request("POST",app+"/evaluates",review).statusCode());
            copyEpub("PS006",file);
            assertTrue(request("GET",app+"/coverage",null).body().contains("\"canEvaluate\":false"));
            assertTrue(request("GET",web+"/evaluate-eligibility",null).body().contains("\"canEvaluate\":false"));
            assertEquals(409,request("POST",web+"/reading-progress",webProgress).statusCode());
            assertEquals(409,request("POST",app+"/coverage",batch).statusCode());
            String newVersion=new CoverageCatalog().forBook(book).version();
            assertEquals(200,request("POST",web+"/reading-progress",webProgress.replace(version,newVersion).replace("4999","5000")).statusCode());
            assertTrue(request("GET",app+"/coverage",null).body().contains("\"canEvaluate\":true"));
            assertEquals(201,request("POST",app+"/evaluates",review).statusCode());
            loan.setStatus("REVOKED"); access.saveAndFlush(loan);
            assertEquals(403,request("GET",web+"/content",null).statusCode());
            String revokedBatch="{\"contentVersion\":\""+newVersion+"\",\"offsetVersion\":1,\"spans\":[[0,1]]}";
            assertEquals(403,request("POST",app+"/coverage",revokedBatch).statusCode());
        } finally {
            jdbc.update("DELETE FROM evaluate WHERE book_id=?",id);
            jdbc.update("DELETE FROM app_reading_coverage WHERE book_id=? AND customer_id=?",id,userId);
            jdbc.update("DELETE FROM book_reading_progress WHERE book_id=? AND customer_id=?",id,userId);
            jdbc.update("DELETE FROM access_record WHERE book_id=? AND customer_id=?",id,userId);
            if(books.existsById(id)) books.deleteById(id);
            if(customers.existsById(userId)) customers.deleteById(userId);
            if(account.getAccount_id()>0 && accounts.existsById(account.getAccount_id())) accounts.deleteById(account.getAccount_id());
            Files.deleteIfExists(file);
        }
    }
}
