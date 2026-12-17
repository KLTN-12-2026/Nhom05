package com.example.demochatbot.repository;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.model.Order_Item;
import com.example.demochatbot.model.Orders;
import com.example.demochatbot.dto.RentalPaymentLine;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * ============================================================================
 * Repository: OrderItemRepository
 * Mô tả: Quản lý chi tiết các cuốn sách trong đơn hàng (gói thuê, ngày thuê, giá khoai)
 * ============================================================================
 */
@Repository
public interface OrderItemRepository extends JpaRepository<Order_Item, Integer> {

    String PAID_RENTAL = """
            where o.orderType = 'RENT_BOOK' and o.paymentCurrency = 'POTATO'
              and o.payment_status in ('PAID', 'SUCCESS') and o.total_amount >= 0
            """;

    @Query("""
            select new com.example.demochatbot.dto.RentalPaymentLine(
                o.orders_id, o.customer.customer_id, i.book.book_id, o.total_amount, i.price)
            from Order_Item i join i.orders o
            """ + PAID_RENTAL + " order by o.orders_id, i.order_item_id")
    List<RentalPaymentLine> findPaidRentalLines();

    // Sum receipts once, even when a checkout has multiple books or reuses a reading entitlement.
    @Query("select coalesce(sum(o.total_amount), 0.0) from Orders o " + PAID_RENTAL)
    double sumPaidRentals();

    @Query("SELECT oi FROM Order_Item oi WHERE oi.orders = :orders")
    List<Order_Item> findByOrders(@Param("orders") Orders orders);

    @Query("SELECT oi FROM Order_Item oi WHERE oi.orders.orders_id = :ordersId")
    List<Order_Item> findByOrdersId(@Param("ordersId") int ordersId);

    @Query("SELECT oi FROM Order_Item oi WHERE oi.orders.customer = :customer AND oi.book = :book ORDER BY oi.orders.order_date DESC")
    List<Order_Item> findLatestByCustomerAndBook(@Param("customer") Customer customer, @Param("book") Book book);
}
